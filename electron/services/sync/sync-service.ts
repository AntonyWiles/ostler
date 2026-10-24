/**
 * Runs sync for every shared project on this PC (docs/plans/integrations/shared-folder-sync.md,
 * "Watching the folder", S9a).
 *
 * For each `sync_shares` row it opens the folder, watches it, and pulls (after
 * reading the member files) whenever it may have changed. Changes made here are
 * pushed a few seconds after they reach the outbox, Library files with them, and
 * a snapshot is written every 500 pushed changes or once a day. Work on one share
 * runs one step at a time. Its state (`up-to-date`, `catching-up`,
 * `cannot-reach-folder` or `problems`) is kept for the renderer, which never
 * sees keys, invites or file contents.
 */
import Database from 'better-sqlite3'
import * as path from 'node:path'
import { userInfo } from 'node:os'
import type {
  ShareMember,
  ShareProblem,
  ShareRole,
  ShareState,
  ShareStatus
} from '@shared/ostler-api/sharing-types'
import { FolderTransport, type SyncTransport } from './folder-transport'
import { retryWaiting } from './apply'
import { pullLibraryFiles, pushLibraryFiles, type LibraryFileStore } from './library-files'
import { pullRecords, pushRecords } from './records'
import {
  answerPersonLink,
  PersonLinkError,
  unlinkedLookalikes,
  type PersonLinkCandidate
} from './person-links'
import { attachSyncCapture } from './capture'
import {
  inviteFor,
  isServerLocation,
  joinShare,
  refreshMembers,
  shareProject,
  SharingError,
  type JoinResult,
  type MePerson
} from './sharing'
import { type SnapshotProject } from './snapshot-file'
import { refreshKeys, removeMember, RemoveMemberError } from './rotation'
import { assertOwner, myRoleOf, refreshRoles, roleOf, writeRoleChange } from './roles'
import { latestSnapshot, writeSnapshot } from './snapshots'
import { identityKeys, keyGenerationOf, projectKeyFor, projectKeyring } from './sync-keys'
import { pullChanges, pushChanges, type AssignedToMe } from './sync-runner'
import { pullSettings, pushSettings, type SettingsStore } from './settings-sync'
import { PERSONAL_PROJECT_ID } from './synced-tables'
import {
  allowDevice,
  applyRevocations,
  completePairing,
  createPersonalSpace,
  devicesOf,
  DEVICES_FOLDER,
  pendingRequests,
  removeDevice,
  requestPairing,
  type PendingRequest,
  type PersonalDevice
} from './personal-space'

/** How often each share checks its outbox. */
const PUSH_CHECK_MS = 3_000
/** A snapshot after this many pushed changes… */
const SNAPSHOT_EVERY_CHANGES = 500
/** …or this long after the last one. */
const SNAPSHOT_EVERY_MS = 24 * 60 * 60 * 1000
/** A pull at least this often, even when the folder sends no events. */
const PULL_EVERY_MS = 60_000
/** A setting changed here goes to the other devices this long after the last change (settings follow the person). */
const SETTINGS_PUSH_DELAY_MS = 5_000

export interface SyncServiceOptions {
  databasePath: string
  library: LibraryFileStore
  /** The project's own settings from the config store, for snapshots; null when it is gone. */
  projectSettings(projectId: string): SnapshotProject | null
  /** Another PC changed the project's own settings: put them in the config store. */
  applyProjectSettings?(projectId: string, project: SnapshotProject): void
  /** Rows of the project changed through sync: the renderer reloads them. */
  onProjectChanged(projectId: string): void
  /** The share state of a project changed. */
  onStateChanged(projectId: string): void
  /** Another PC assigned a task to this PC's Me: the person is told once per assignment (D11). */
  onAssigned?(event: AssignedToMe): void
  /** A device asked to join this PC's personal share: the notice says its name and code. */
  onPairingRequest?(request: PendingRequest): void
  /** The settings that follow the person (settings-sync.ts): the config store. */
  settings?: SettingsStore
  /** The name this PC's member shows to the others. */
  memberName?(): string
  /** This PC's Me person, sent with its member file; null when there is none. */
  me?(): MePerson | null
  logError(message: string, error: unknown): void
  /** A share kept on a sync server (phase 7): its space, signed in. */
  openServer?(location: string): SyncTransport
  /** Tests: the folder transport, and timer lengths. */
  openTransport?(folder: string): SyncTransport
  pushCheckMs?: number
  scanIntervalMs?: number
}

interface ShareRow {
  project_id: string
  share_id: string
  folder: string
  member_id: string
  kind: 'project' | 'personal'
}

interface Running {
  projectId: string
  shareId: string
  folder: string
  transport: SyncTransport
  status: ShareStatus
  problems: ShareProblem[]
  /** One step at a time. */
  queue: Promise<void>
  stopWatch: () => void
  pushedSinceSnapshot: number
  lastSnapshotAt: number
  /** Another member removed this PC: it stops sending. */
  removed: boolean
  /** The personal share: no records, library files or project notices. */
  personal: boolean
  /** The personal share's settings are sent only after its first pull, so a new device never sends its defaults over the person's settings. */
  settingsPulled: boolean
}

export class SyncService {
  private readonly db: Database.Database
  private readonly running = new Map<string, Running>()
  private pushTimer: ReturnType<typeof setInterval> | null = null
  private pullTimer: ReturnType<typeof setInterval> | null = null
  private stopPairingWatch: () => void = () => undefined
  private settingsTimer: ReturnType<typeof setTimeout> | null = null
  /** Pairing requests already announced, by device id, so each is announced once. */
  private readonly announcedRequests = new Set<string>()
  private stopped = false

  constructor(private readonly options: SyncServiceOptions) {
    this.db = new Database(options.databasePath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('busy_timeout = 5000')
    // Merging people ("Is this Bob?") writes rows a user chose, which must be captured and sent.
    // Applied changes are written under withSyncApplying, so they stay uncaptured.
    attachSyncCapture(this.db)
  }

  /** Starts every share this PC has, the pairing watch, and the push check. */
  start(): void {
    for (const share of this.shares()) this.open(share)
    this.watchPairingRequests()
    this.pushTimer = setInterval(() => this.pushAll(), this.options.pushCheckMs ?? PUSH_CHECK_MS)
    this.pullTimer = setInterval(() => {
      for (const running of this.running.values()) {
        // People and settings change without rows changing: they go out with this.
        void this.enqueue(running, () => this.pushStep(running))
        this.schedulePull(running)
      }
    }, PULL_EVERY_MS)
  }

  /** Stops watching and waits for the work in hand; then closes the database. */
  async stop(): Promise<void> {
    this.stopped = true
    if (this.pushTimer) clearInterval(this.pushTimer)
    if (this.pullTimer) clearInterval(this.pullTimer)
    if (this.settingsTimer) clearTimeout(this.settingsTimer)
    this.stopPairingWatch()
    const pending = [...this.running.values()].map((running) => {
      running.stopWatch()
      return running.queue
    })
    this.running.clear()
    await Promise.allSettled(pending)
    this.db.close()
  }

  isShared(projectId: string): boolean {
    return this.shareRow(projectId) !== null
  }

  /** The state the renderer shows; null for a project that isn't shared. */
  stateOf(projectId: string): ShareState | null {
    const share = this.shareRow(projectId)
    if (!share) return null
    const running = this.running.get(projectId)
    const members = this.peopleOf(share)
    const count = (sql: string, id: string) => (this.db.prepare(sql).get({ id }) as { n: number }).n
    const lastSyncedAt = (
      this.db
        .prepare('SELECT last_synced_at FROM sync_shares WHERE project_id = @projectId')
        .get({ projectId }) as { last_synced_at: number | null }
    ).last_synced_at
    return {
      projectId,
      status: running?.status ?? 'cannot-reach-folder',
      folder: share.folder,
      members,
      lastSyncedAt,
      waitingToSend: count(
        'SELECT COUNT(*) AS n FROM sync_outbox WHERE project_id = @id',
        projectId
      ),
      waitingToApply: count(
        'SELECT COUNT(*) AS n FROM sync_pending WHERE share_id = @id',
        share.share_id
      ),
      problems: running?.problems ?? [],
      removed: running?.removed ?? false,
      myRole: myRoleOf(this.db, projectId) ?? 'owner'
    }
  }

  /** Starts sharing a project through `folder`. The invite is read with `invite`. */
  async share(projectId: string, folder: string): Promise<void> {
    const project = this.options.projectSettings(projectId)
    if (!project) throw new Error('Project not found')
    const transport = this.transportFor(folder)
    await shareProject(this.db, transport, projectId, {
      folder,
      memberName: this.memberName(),
      project,
      me: this.options.me?.() ?? null
    })
    const share = this.shareRow(projectId)
    if (share) this.open(share, transport)
    this.options.onStateChanged(projectId)
  }

  /**
   * The invite for a shared project, giving the joiner `role` (an Editor by
   * default). Only an Owner may invite (D1). A secret: main puts it on the
   * clipboard; never log it.
   */
  invite(projectId: string, role: 'editor' | 'viewer' = 'editor'): string | null {
    assertOwner(this.db, projectId)
    return inviteFor(this.db, projectId, role)
  }

  /** Changes a person's role in a shared project. Only an Owner may (D1, D7). */
  async setRole(projectId: string, personKey: string, role: ShareRole): Promise<void> {
    assertOwner(this.db, projectId)
    const running = this.running.get(projectId)
    if (!running) throw new Error('Project is not shared')
    let failure: unknown = null
    await this.enqueue(running, async () => {
      try {
        await writeRoleChange(this.db, running.transport, projectId, personKey, role)
      } catch (error) {
        failure = error
      }
    })
    if (failure) throw failure
    this.options.onStateChanged(projectId)
  }

  /**
   * Joins a shared project from an invite through `folder`. The caller makes the
   * project's entry in the config store from what this returns, before the
   * project shows anywhere.
   */
  async join(invite: string, folder: string): Promise<JoinResult> {
    const transport = this.transportFor(folder)
    const result = await joinShare(this.db, transport, invite, {
      folder,
      memberName: this.memberName(),
      me: this.options.me?.() ?? null
    })
    const share = this.shareRow(result.projectId)
    if (share) this.open(share, transport)
    this.options.onProjectChanged(result.projectId)
    return result
  }

  /**
   * Removes another member from a shared project: the share moves to a new key
   * they never get, and a snapshot with it is written so a PC joining later
   * needs nothing from them. They keep what they already had.
   */
  async removeMember(projectId: string, memberId: string): Promise<void> {
    assertOwner(this.db, projectId)
    const running = this.running.get(projectId)
    if (!running) throw new Error('Project is not shared')
    let failure: unknown = null
    await this.enqueue(running, async () => {
      try {
        await removeMember(this.db, running.transport, projectId, memberId)
        const keys = this.keysFor(projectId)
        if (keys) {
          await writeSnapshot(
            this.db,
            running.transport,
            projectId,
            keys,
            this.options.projectSettings(projectId) ?? undefined
          )
          running.pushedSinceSnapshot = 0
          running.lastSnapshotAt = Date.now()
        }
      } catch (error) {
        failure = error
      }
    })
    if (failure) throw failure
    this.options.onStateChanged(projectId)
  }

  /**
   * Removes a person from a shared project: each of their devices is removed in
   * turn (one key rotation per device). Refuses this person (this PC's own).
   */
  async removePerson(projectId: string, personKey: string): Promise<void> {
    assertOwner(this.db, projectId)
    const share = this.shareRow(projectId)
    if (!share) throw new RemoveMemberError('not-shared')
    const person = this.peopleOf(share).find((candidate) => candidate.personKey === personKey)
    if (!person) throw new RemoveMemberError('not-a-member')
    if (person.isMe) throw new RemoveMemberError('this-pc')
    for (const device of person.devices) await this.removeMember(projectId, device.memberId)
  }

  /** The "Is this Bob?" candidates in a shared project (none when it is not shared). */
  personLinks(projectId: string): PersonLinkCandidate[] {
    if (!this.shareRow(projectId)) return []
    return unlinkedLookalikes(this.db, projectId)
  }

  /** Records the owner's Yes or No to a candidate; Yes merges the two people. */
  answerPersonLink(
    projectId: string,
    personKey: string,
    candidatePersonId: string,
    answer: 'yes' | 'no'
  ): PersonLinkCandidate[] {
    if (!this.shareRow(projectId)) throw new PersonLinkError('not-shared')
    answerPersonLink(this.db, projectId, personKey, candidatePersonId, answer)
    if (answer === 'yes') this.options.onProjectChanged(projectId)
    this.options.onStateChanged(projectId)
    return this.personLinks(projectId)
  }

  /**
   * Stops sharing the project on this PC: it stays here as an ordinary project
   * with everything it has, and nothing more is sent or received. The others
   * keep the share (S7d rotates the key when someone leaves).
   */
  async leave(projectId: string): Promise<void> {
    const share = this.shareRow(projectId)
    if (!share) return
    const running = this.running.get(projectId)
    if (running) {
      running.stopWatch()
      this.running.delete(projectId)
      await running.queue.catch(() => undefined)
    }
    this.db.transaction(() => {
      for (const table of [
        'sync_members',
        'sync_applied',
        'sync_pending',
        'sync_records',
        'sync_keys'
      ]) {
        this.db.prepare(`DELETE FROM ${table} WHERE share_id = @shareId`).run({
          shareId: share.share_id
        })
      }
      for (const table of ['sync_outbox', 'sync_field_stamps', 'sync_shares']) {
        this.db.prepare(`DELETE FROM ${table} WHERE project_id = @projectId`).run({ projectId })
      }
    })()
    this.options.onStateChanged(projectId)
  }

  /** Pushes and pulls a project now (the Sync now action). */
  async syncNow(projectId: string): Promise<void> {
    const running = this.running.get(projectId)
    if (!running) return
    this.enqueue(running, () => this.pushStep(running))
    await this.enqueue(running, () => this.pullStep(running))
  }

  // ─── Personal space (prompt 09) ─────────────────────────────────────────

  /** The space folder (the Ostler folder) of this PC's personal share; null when it has none. */
  personalSpaceFolder(): string | null {
    const row = this.shareRow(PERSONAL_PROJECT_ID)
    return row ? path.dirname(row.folder) : null
  }

  /** Makes this PC's personal share in `root` and starts running it. */
  async createPersonalSpace(root: string, deviceName: string): Promise<void> {
    await createPersonalSpace(this.db, root, deviceName)
    this.openPersonal()
  }

  /** Asks the personal share in `spaceFolder` to let this PC join; returns the device id. */
  requestPairing(spaceFolder: string, deviceName: string): Promise<string> {
    return requestPairing(this.db, spaceFolder, deviceName)
  }

  /** The devices asking to join, with their codes (this PC must already be paired). */
  pendingPairingRequests(spaceFolder: string): Promise<PendingRequest[]> {
    return pendingRequests(this.db, spaceFolder)
  }

  /** Lets a requesting device in (this PC must already be paired). */
  allowDevice(spaceFolder: string, deviceId: string): Promise<void> {
    return allowDevice(this.db, spaceFolder, deviceId)
  }

  /** This PC's side of pairing: `'paired'` once it has joined the personal share. */
  async completePairing(spaceFolder: string): Promise<'waiting' | 'paired'> {
    const result = await completePairing(this.db, spaceFolder)
    if (result === 'paired') this.openPersonal()
    return result
  }

  /** The devices of this person, as the personal share knows them. */
  personalDevices(): PersonalDevice[] {
    return devicesOf(this.db)
  }

  /**
   * Removes one of this person's devices from the personal share and every project share
   * it is in (D20), then writes a snapshot of the personal share for the PCs that join later.
   */
  async removePersonalDevice(spaceFolder: string, deviceId: string): Promise<void> {
    const running = this.running.get(PERSONAL_PROJECT_ID)
    if (!running) throw new Error('The personal space is not running')
    let failure: unknown = null
    await this.enqueue(running, async () => {
      try {
        await removeDevice(this.db, spaceFolder, deviceId, (folder) => this.transportFor(folder))
        const keys = this.keysFor(PERSONAL_PROJECT_ID)
        if (keys) await writeSnapshot(this.db, running.transport, PERSONAL_PROJECT_ID, keys)
      } catch (error) {
        failure = error
      }
    })
    if (failure) throw failure
  }

  /**
   * A setting changed on this PC: the personal share sends it to the other devices a few seconds
   * after the last change. Nothing is sent when the setting is the same as the one already sent.
   */
  settingsChanged(): void {
    const running = this.running.get(PERSONAL_PROJECT_ID)
    if (!running || this.stopped) return
    if (this.settingsTimer) clearTimeout(this.settingsTimer)
    this.settingsTimer = setTimeout(() => {
      this.settingsTimer = null
      void this.enqueue(running, () => this.pushStep(running))
    }, SETTINGS_PUSH_DELAY_MS)
  }

  /** Starts the personal share, once this PC has one (after creating or pairing). */
  openPersonal(): void {
    const share = this.shareRow(PERSONAL_PROJECT_ID)
    if (!share) return
    this.open(share)
    this.watchPairingRequests()
  }

  /** Announces each new pairing request in the personal space, now and as the folder changes. */
  private watchPairingRequests(): void {
    this.stopPairingWatch()
    this.stopPairingWatch = () => undefined
    const space = this.personalSpaceFolder()
    if (!space || this.stopped) return
    const devices = this.transportFor(path.join(space, DEVICES_FOLDER))
    const check = (): void => {
      void pendingRequests(this.db, space)
        .then((requests) => {
          for (const request of requests) {
            if (this.announcedRequests.has(request.deviceId)) continue
            this.announcedRequests.add(request.deviceId)
            this.options.onPairingRequest?.(request)
          }
        })
        .catch((error) => this.options.logError('Pairing requests could not be read:', error))
    }
    try {
      this.stopPairingWatch = devices.watch(check)
    } catch (error) {
      this.options.logError('Could not watch the pairing folder:', error)
    }
    check()
  }

  // ─── Running shares ─────────────────────────────────────────────────────

  private open(share: ShareRow, transport = this.transportFor(share.folder)): void {
    if (this.stopped || this.running.has(share.project_id)) return
    const running: Running = {
      projectId: share.project_id,
      shareId: share.share_id,
      folder: share.folder,
      transport,
      status: 'catching-up',
      problems: [],
      queue: Promise.resolve(),
      stopWatch: () => undefined,
      pushedSinceSnapshot: 0,
      lastSnapshotAt: 0,
      removed: false,
      personal: share.kind === 'personal',
      settingsPulled: false
    }
    this.running.set(share.project_id, running)
    try {
      running.stopWatch = transport.watch(() => this.schedulePull(running))
    } catch (error) {
      this.setStatus(running, 'cannot-reach-folder', [])
      this.options.logError('Could not watch a shared folder:', error)
    }
    this.enqueue(running, async () => {
      running.lastSnapshotAt = await this.lastOwnSnapshotAt(running)
    })
    this.schedulePull(running)
  }

  private schedulePull(running: Running): void {
    void this.enqueue(running, () => this.pullStep(running))
  }

  private pushAll(): void {
    for (const running of this.running.values()) {
      const waiting = (
        this.db
          .prepare('SELECT COUNT(*) AS n FROM sync_outbox WHERE project_id = @projectId')
          .get({ projectId: running.projectId }) as { n: number }
      ).n
      if (waiting > 0) void this.enqueue(running, () => this.pushStep(running))
    }
  }

  private enqueue(running: Running, step: () => Promise<void>): Promise<void> {
    running.queue = running.queue.then(async () => {
      if (this.stopped || this.running.get(running.projectId) !== running) return
      try {
        await step()
      } catch (error) {
        this.setStatus(running, 'cannot-reach-folder', [])
        this.options.logError('Shared folder sync failed:', error)
      }
    })
    return running.queue
  }

  private async pushStep(running: Running): Promise<void> {
    const keys = this.keysFor(running.projectId)
    if (!keys || running.removed) return
    // People and settings first, so the changes that name them find them. The personal share has
    // no records and no library files: its rows are its changes.
    if (!running.personal) {
      await pushRecords(
        this.db,
        running.transport,
        running.projectId,
        keys,
        this.options.projectSettings(running.projectId)
      )
    } else if (this.options.settings && running.settingsPulled) {
      await pushSettings(this.db, running.transport, keys, this.options.settings.getOwn())
    }
    let pushed = 0
    for (;;) {
      const result = await pushChanges(this.db, running.transport, running.projectId, keys)
      pushed += result.written
      if (result.written === 0) break
    }
    const files = running.personal
      ? null
      : await pushLibraryFiles(
          this.db,
          running.transport,
          running.projectId,
          keys,
          this.options.library
        )
    running.pushedSinceSnapshot += pushed
    const now = Date.now()
    if (
      running.pushedSinceSnapshot >= SNAPSHOT_EVERY_CHANGES ||
      now - running.lastSnapshotAt >= SNAPSHOT_EVERY_MS
    ) {
      await writeSnapshot(
        this.db,
        running.transport,
        running.projectId,
        keys,
        this.options.projectSettings(running.projectId) ?? undefined
      )
      running.pushedSinceSnapshot = 0
      running.lastSnapshotAt = now
    }
    if (files && files.problems.length > 0) {
      const problems = files.problems.map((problem): ShareProblem => ({
        kind: 'library',
        reason: problem.reason
      }))
      this.setStatus(running, 'problems', [...running.problems, ...problems])
    }
    if (pushed > 0 && !running.personal) this.options.onStateChanged(running.projectId)
  }

  private async pullStep(running: Running): Promise<void> {
    if (!this.keysFor(running.projectId)) return
    this.setStatus(running, 'catching-up', running.problems)
    // Key changes first: they can bring a new key and members from before them.
    const keyChanges = await refreshKeys(this.db, running.transport, running.projectId)
    if (keyChanges.removed) {
      running.removed = true
      this.setStatus(running, 'problems', [])
      return
    }
    const keys = { projectKey: projectKeyring(this.db, running.projectId) }
    const members = await refreshMembers(
      this.db,
      running.transport,
      running.shareId,
      keys.projectKey
    )
    if (running.personal) {
      // A revoked device's member is removed here too, whichever PC wrote the revocation.
      await applyRevocations(this.db, path.dirname(running.folder))
      if (this.options.settings) {
        const settings = await pullSettings(this.db, running.transport, keys, this.options.settings)
        for (const problem of settings.problems) {
          this.options.logError('A shared setting could not be read:', problem.reason)
        }
        if (!running.settingsPulled) {
          // This PC's own settings go out after the first read, once the others' are in.
          running.settingsPulled = true
          void this.enqueue(running, () => this.pushStep(running))
        }
      }
      const pulled = await pullChanges(this.db, running.transport, running.projectId, keys)
      const problems: ShareProblem[] = [
        ...keyChanges.problems.map((problem) => ({ kind: 'key' as const, reason: problem.reason })),
        ...members.problems.map((problem) => ({ kind: 'member' as const, reason: problem.reason })),
        ...pulled.problems.map((problem) => ({ kind: 'change' as const, reason: problem.reason }))
      ]
      this.setStatus(running, problems.length > 0 ? 'problems' : 'up-to-date', problems)
      return
    }
    // Roles after members (they name the signers) and before changes (they decide what a change may do).
    const roles = await refreshRoles(this.db, running.transport, running.shareId, keys.projectKey)
    const records = await pullRecords(this.db, running.transport, running.projectId, keys)
    if (records.project) this.options.applyProjectSettings?.(running.projectId, records.project)
    if (records.people > 0) retryWaiting(this.db, running.shareId)
    const pulled = await pullChanges(this.db, running.transport, running.projectId, keys)
    for (const event of pulled.assignedToMe) this.options.onAssigned?.(event)
    const files = await pullLibraryFiles(
      this.db,
      running.transport,
      running.projectId,
      keys,
      this.options.library
    )
    const problems: ShareProblem[] = [
      ...keyChanges.problems.map((problem) => ({ kind: 'key' as const, reason: problem.reason })),
      ...members.problems.map((problem) => ({ kind: 'member' as const, reason: problem.reason })),
      ...roles.problems.map((problem) => ({ kind: 'role' as const, reason: problem.reason })),
      ...records.problems.map((problem) => ({ kind: 'record' as const, reason: problem.reason })),
      ...pulled.problems.map((problem) => ({ kind: 'change' as const, reason: problem.reason })),
      ...files.problems.map((problem) => ({ kind: 'library' as const, reason: problem.reason }))
    ]
    this.setStatus(running, problems.length > 0 ? 'problems' : 'up-to-date', problems)
    if (keyChanges.read > 0) this.options.onStateChanged(running.projectId)
    if (pulled.files > 0 || files.files > 0 || records.people > 0 || records.project) {
      this.options.onProjectChanged(running.projectId)
    }
  }

  private setStatus(running: Running, status: ShareStatus, problems: ShareProblem[]): void {
    const changed =
      running.status !== status || JSON.stringify(problems) !== JSON.stringify(running.problems)
    running.status = status
    running.problems = problems
    if (changed && !running.personal) this.options.onStateChanged(running.projectId)
  }

  private async lastOwnSnapshotAt(running: Running): Promise<number> {
    const latest = await latestSnapshot(running.transport)
    if (!latest) return 0
    const wall = Number(latest.split('/').pop()?.slice(0, 15))
    return Number.isFinite(wall) ? wall : 0
  }

  /** The current key and its generation, for sealing; null when the project has none. */
  private keysFor(
    projectId: string
  ): { projectKey: Buffer; keyGeneration: number; privateKey: string } | null {
    const projectKey = projectKeyFor(this.db, projectId)
    if (!projectKey) return null
    return {
      projectKey,
      keyGeneration: keyGenerationOf(this.db, projectId),
      privateKey: identityKeys(this.db).privateKey
    }
  }

  private shares(): ShareRow[] {
    return this.db
      .prepare('SELECT project_id, share_id, folder, member_id, kind FROM sync_shares')
      .all() as ShareRow[]
  }

  private shareRow(projectId: string): ShareRow | null {
    return (
      (this.db
        .prepare(
          'SELECT project_id, share_id, folder, member_id, kind FROM sync_shares WHERE project_id = @projectId'
        )
        .get({ projectId }) as ShareRow | undefined) ?? null
    )
  }

  private transportFor(folder: string): SyncTransport {
    const opened = this.options.openTransport?.(folder)
    if (opened) return opened
    if (isServerLocation(folder)) {
      if (!this.options.openServer) throw new SharingError('no-sync-server')
      return this.options.openServer(folder)
    }
    return new FolderTransport(folder, { scanIntervalMs: this.options.scanIntervalMs })
  }

  /**
   * The people in a share: members grouped by person key (their device key when
   * they have no certificate). Each person's name is the newest Me name among
   * their devices, else their newest device's name.
   */
  private peopleOf(share: ShareRow): ShareMember[] {
    const rows = this.db
      .prepare(
        `SELECT member_id, name, joined_at, me, COALESCE(person_public_key, public_key) AS person_key
         FROM sync_members WHERE share_id = @shareId AND removed_at IS NULL ORDER BY joined_at, name`
      )
      .all({ shareId: share.share_id }) as {
      member_id: string
      name: string
      joined_at: number
      me: string | null
      person_key: string
    }[]
    const byPerson = new Map<string, typeof rows>()
    for (const row of rows) {
      byPerson.set(row.person_key, [...(byPerson.get(row.person_key) ?? []), row])
    }
    const people = [...byPerson].map(([personKey, devices]): ShareMember => {
      // Rows are oldest first, so the newest device is last.
      const named = [...devices]
        .reverse()
        .map((device) => meName(device.me))
        .find(Boolean)
      return {
        personKey,
        name: named ?? devices[devices.length - 1].name,
        role: roleOf(this.db, share.share_id, personKey),
        devices: devices.map((device) => ({
          memberId: device.member_id,
          name: device.name,
          isThisPc: device.member_id === share.member_id,
          joinedAt: device.joined_at
        })),
        isMe: devices.some((device) => device.member_id === share.member_id),
        joinedAt: Math.min(...devices.map((device) => device.joined_at))
      }
    })
    return people.sort((a, b) => a.joinedAt - b.joinedAt || a.name.localeCompare(b.name))
  }

  private memberName(): string {
    const named = this.options.memberName?.().trim()
    if (named) return named
    try {
      return userInfo().username || 'Ostler user'
    } catch {
      return 'Ostler user'
    }
  }
}

/** The name on a stored Me card (JSON), or null. */
function meName(me: string | null): string | null {
  if (!me) return null
  try {
    const { name } = JSON.parse(me) as { name?: unknown }
    return typeof name === 'string' && name ? name : null
  } catch {
    return null
  }
}
