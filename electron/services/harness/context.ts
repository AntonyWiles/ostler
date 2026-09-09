import * as fs from 'fs'
import * as path from 'path'
import { createHash, randomUUID } from 'crypto'
import type {
  HarnessEventType,
  HarnessProjectState,
  HarnessReport,
  WatchedProject
} from '@shared/nexus-api'
import type { EventDatabase } from '../event-database'
import { writeCommitRules } from '../harness-commit-hook'
import {
  DEFAULT_MAX_WORKSPACE_SLOTS,
  emptyState,
  generateSessionToken,
  type MonitorState,
  type NexusRepositoryMetadata,
  type StoredHarnessState,
  type StoredWorkspaceSlot
} from './types'

export interface HarnessContext {
  readonly root: string
  readonly dataDir: string
  readonly database: EventDatabase
  readonly projects: Map<string, MonitorState>

  loadState(projectId: string): StoredHarnessState | null
  saveState(projectId: string, state: StoredHarnessState): void
  mutate(project: WatchedProject, mutation: (state: StoredHarnessState) => void): void
  recordEvent(
    project: WatchedProject,
    eventType: HarnessEventType,
    session: { id: string; title: string },
    details: string
  ): void

  /**
   * Whether a queued task's linked planning work is dispatchable right now.
   * Every path that hands a task to an agent asks this, so a task can be queued
   * long before its dependencies are met and simply waits its turn -- the same
   * answer for the embedded runner, an external agent claiming over HTTP, and
   * auto-continuation. Always true for a task with no planning work behind it.
   */
  isTaskDispatchable(
    projectId: string,
    planningWorkItemId: string | null,
    sessionId?: string
  ): boolean

  /** How many planning dependencies still stand between a queued task and an agent. */
  unmetDependencyCount(
    projectId: string,
    planningWorkItemId: string | null,
    sessionId?: string
  ): number

  projectDir(projectId: string): string
  snapshotPath(projectId: string, snapshotId: string): string
  workspaceDir(projectId: string, sessionId: string): string
  mergeReviewDir(projectId: string, sessionId: string): string
  humanReconciliationDir(projectId: string): string
  humanReconciliationMetadataPath(projectId: string): string
  driftCheckDir(projectId: string, sessionId: string): string
  recoveryPath(projectId: string, recoveryId: string, relativePath: string): string
  commitRulesPath(projectId: string): string
  commitHooksDir(projectId: string, sessionId: string): string
  commitValidatorPath(projectId: string, sessionId: string): string
  controlDir(projectId: string): string
  repositoryMetadataPath(projectId: string): string
  saveRepositoryMetadata(projectId: string, metadata: NexusRepositoryMetadata): void
  loadRepositoryMetadata(projectId: string): NexusRepositoryMetadata | null
  comparisonHistoryPath(projectId: string): string
  loadComparisonHistory(projectId: string): {
    lastEqualAt: string | null
    checkedAt: string | null
  }
  saveComparisonHistory(
    projectId: string,
    history: { lastEqualAt: string | null; checkedAt: string | null }
  ): void
  reportDir(projectId: string): string
  claimWorkspaceSlot(project: WatchedProject, sessionId: string): StoredWorkspaceSlot
  releaseWorkspaceSlot(project: WatchedProject, slotId: string): void
  syncCommitRules(project: WatchedProject): void
  getState(project: WatchedProject): HarnessProjectState
  getReport(project: WatchedProject): HarnessReport
}

export class HarnessContextImpl implements HarnessContext {
  readonly root: string
  readonly projects = new Map<string, MonitorState>()

  constructor(
    readonly dataDir: string,
    readonly database: EventDatabase,
    private readonly getStateFn: (project: WatchedProject) => HarnessProjectState,
    private readonly getReportFn: (project: WatchedProject) => HarnessReport
  ) {
    this.root = path.join(dataDir, 'harness')
    fs.mkdirSync(this.root, { recursive: true })
  }

  private unmetFn:
    | ((projectId: string, planningWorkItemId: string, sessionId?: string) => number)
    | null = null

  setDispatchableResolver(
    resolver:
      | ((projectId: string, planningWorkItemId: string, sessionId?: string) => number)
      | null
  ): void {
    this.unmetFn = resolver
  }

  unmetDependencyCount(
    projectId: string,
    planningWorkItemId: string | null,
    sessionId?: string
  ): number {
    if (!planningWorkItemId || !this.unmetFn) return 0
    try {
      return this.unmetFn(projectId, planningWorkItemId, sessionId)
    } catch {
      // A planning lookup that fails must not strand the queue.
      return 0
    }
  }

  isTaskDispatchable(
    projectId: string,
    planningWorkItemId: string | null,
    sessionId?: string
  ): boolean {
    return this.unmetDependencyCount(projectId, planningWorkItemId, sessionId) === 0
  }

  getState(project: WatchedProject): HarnessProjectState {
    return this.getStateFn(project)
  }

  getReport(project: WatchedProject): HarnessReport {
    return this.getReportFn(project)
  }

  projectDir(projectId: string): string {
    const key = createHash('sha256').update(projectId).digest('hex')
    return path.join(this.root, key)
  }

  snapshotPath(projectId: string, snapshotId: string): string {
    return path.join(this.projectDir(projectId), 'snapshots', `${snapshotId}.bin`)
  }

  workspaceDir(projectId: string, sessionId: string): string {
    return path.join(this.projectDir(projectId), 'workspaces', sessionId)
  }

  mergeReviewDir(projectId: string, sessionId: string): string {
    return path.join(this.projectDir(projectId), 'merge-reviews', sessionId)
  }

  humanReconciliationDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'human-reconciliation')
  }

  humanReconciliationMetadataPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'human-reconciliation.json')
  }

  driftCheckDir(projectId: string, sessionId: string): string {
    return path.join(this.projectDir(projectId), 'drift-checks', sessionId)
  }

  recoveryPath(projectId: string, recoveryId: string, relativePath: string): string {
    const recoveryRoot = path.join(this.projectDir(projectId), 'recoveries', recoveryId)
    const artifactPath = path.resolve(recoveryRoot, relativePath)
    if (artifactPath !== recoveryRoot && !artifactPath.startsWith(`${recoveryRoot}${path.sep}`)) {
      throw new Error('Snapshot path is outside the Nexus recovery directory')
    }
    return artifactPath
  }

  commitRulesPath(projectId: string): string {
    return path.join(this.root, projectId, 'commit-policy', 'rules.json')
  }

  commitHooksDir(projectId: string, sessionId: string): string {
    return path.join(this.root, projectId, 'commit-policy', 'sessions', sessionId, 'hooks')
  }

  commitValidatorPath(projectId: string, sessionId: string): string {
    return path.join(
      this.root,
      projectId,
      'commit-policy',
      'sessions',
      sessionId,
      'validate-commit.cjs'
    )
  }

  controlDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'control')
  }

  repositoryMetadataPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'control-repository.json')
  }

  saveRepositoryMetadata(projectId: string, metadata: NexusRepositoryMetadata): void {
    const directory = this.projectDir(projectId)
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(
      this.repositoryMetadataPath(projectId),
      JSON.stringify(metadata, null, 2),
      'utf8'
    )
  }

  loadRepositoryMetadata(projectId: string): NexusRepositoryMetadata | null {
    try {
      return JSON.parse(
        fs.readFileSync(this.repositoryMetadataPath(projectId), 'utf8')
      ) as NexusRepositoryMetadata
    } catch {
      return null
    }
  }

  comparisonHistoryPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'origin-comparison.json')
  }

  loadComparisonHistory(projectId: string): {
    lastEqualAt: string | null
    checkedAt: string | null
  } {
    try {
      return JSON.parse(fs.readFileSync(this.comparisonHistoryPath(projectId), 'utf8')) as {
        lastEqualAt: string | null
        checkedAt: string | null
      }
    } catch {
      return { lastEqualAt: null, checkedAt: null }
    }
  }

  saveComparisonHistory(
    projectId: string,
    history: { lastEqualAt: string | null; checkedAt: string | null }
  ): void {
    fs.writeFileSync(
      this.comparisonHistoryPath(projectId),
      JSON.stringify(history, null, 2),
      'utf8'
    )
  }

  reportDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'reports')
  }

  syncCommitRules(project: WatchedProject): void {
    writeCommitRules(this.commitRulesPath(project.id), project.harnessCommitRules)
  }

  claimWorkspaceSlot(project: WatchedProject, sessionId: string): StoredWorkspaceSlot {
    let claimed: StoredWorkspaceSlot | undefined
    this.mutate(project, (state) => {
      let free = state.workspaceSlots.find((slot) => slot.sessionId === null)
      if (!free && state.workspaceSlots.length < DEFAULT_MAX_WORKSPACE_SLOTS) {
        const slotId = `slot-${state.workspaceSlots.length + 1}`
        free = { slotId, worktreePath: this.workspaceDir(project.id, slotId), sessionId: null }
        state.workspaceSlots.push(free)
      }
      if (!free) {
        throw new Error(
          `All ${DEFAULT_MAX_WORKSPACE_SLOTS} session workspace slots for this project are in use. Merge or discard an existing session before starting another.`
        )
      }
      free.sessionId = sessionId
      claimed = free
    })
    if (!claimed) throw new Error('Failed to claim a workspace slot')
    return claimed
  }

  releaseWorkspaceSlot(project: WatchedProject, slotId: string): void {
    this.mutate(project, (state) => {
      const slot = state.workspaceSlots.find((item) => item.slotId === slotId)
      if (slot) slot.sessionId = null
    })
  }

  mutate(project: WatchedProject, mutation: (state: StoredHarnessState) => void): void {
    const state = this.loadState(project.id) ?? emptyState()
    mutation(state)
    state.updatedAt = new Date().toISOString()
    this.saveState(project.id, state)
  }

  loadState(projectId: string): StoredHarnessState | null {
    const statePath = path.join(this.projectDir(projectId), 'state.json')
    if (!fs.existsSync(statePath)) return null
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<StoredHarnessState>
      return {
        ...emptyState(),
        ...parsed,
        sessions: (parsed.sessions ?? []).map((session) => ({
          ...session,
          token: session.token ?? generateSessionToken(),
          lastSeenAt: session.lastSeenAt ?? null,
          assignedTaskId: session.assignedTaskId ?? null,
          // Sessions persisted before provenance existed are, by definition,
          // external - embedded sessions did not exist yet when they started.
          provenance: session.provenance ?? 'external',
          embeddedRuntime: session.embeddedRuntime
        })),
        tasks: (parsed.tasks ?? []).map((task) => ({
          ...task,
          reservedBy: task.reservedBy ?? null,
          priority: task.priority ?? 'medium',
          planningWorkItemId: task.planningWorkItemId ?? null,
          autoContinue: task.autoContinue ?? false,
          hold: task.hold ?? false
        })),
        filePresence: parsed.filePresence ?? [],
        questions: parsed.questions ?? [],
        snapshots: parsed.snapshots ?? [],
        recoveryRecords: parsed.recoveryRecords ?? [],
        workspaceSlots: parsed.workspaceSlots ?? []
      }
    } catch {
      throw new Error(`Harness state is corrupt for project ${projectId}`)
    }
  }

  saveState(projectId: string, state: StoredHarnessState): void {
    const projectDir = this.projectDir(projectId)
    fs.mkdirSync(projectDir, { recursive: true })
    const statePath = path.join(projectDir, 'state.json')
    const tempPath = `${statePath}.${randomUUID()}.tmp`
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tempPath, statePath)
  }

  recordEvent(
    project: WatchedProject,
    eventType: HarnessEventType,
    session: { id: string; title: string },
    details: string
  ): void {
    this.database.insertHarnessEvent({
      id: randomUUID(),
      projectId: project.id,
      timestamp: Date.now(),
      eventType,
      agentSessionId: session.id,
      agentTitle: session.title,
      details
    })
  }
}
