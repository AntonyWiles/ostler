import * as fs from 'fs'
import * as path from 'path'
import { createHash, randomUUID } from 'crypto'
import type {
  HarnessEventType,
  HarnessFilePresence,
  HarnessProjectState,
  HarnessRecoveryRecord,
  HarnessSession,
  HarnessSnapshot,
  HarnessTask,
  WatchedProject
} from '@shared/nexus-api'
import type { EventDatabase } from './event-database'

interface StoredSession extends HarnessSession {
  status: 'active' | 'done'
  overview: string
}

interface StoredTask {
  id: string
  title: string
  details: string
  status: 'pending' | 'claimed' | 'complete'
  claimedBy: string | null
}

interface StoredHarnessState {
  version: 1
  updatedAt: string
  sessions: StoredSession[]
  tasks: StoredTask[]
  filePresence: HarnessFilePresence[]
  snapshots: HarnessSnapshot[]
  recoveryRecords: HarnessRecoveryRecord[]
  watcherRunning: boolean
}

interface MonitorState {
  interval: NodeJS.Timeout | null
  lastState: HarnessProjectState
}

export type HarnessFilePresenceAction = 'checkout' | 'lock' | 'clear'
export type HarnessTaskAction = 'claim' | 'release' | 'complete'

/**
 * Nexus-owned coordination state. All state and snapshot bytes are kept under
 * NEXUS_USER_DATA; watched projects are only read for monitoring and snapshot
 * creation. Recovery exports are written back into NEXUS_USER_DATA and never
 * into watched projects.
 */
export class HarnessService {
  private readonly root: string
  private readonly projects = new Map<string, MonitorState>()

  constructor(
    dataDir: string,
    private readonly database: EventDatabase
  ) {
    this.root = path.join(dataDir, 'harness')
    fs.mkdirSync(this.root, { recursive: true })
  }

  startMonitoring(
    project: WatchedProject,
    pollIntervalMs: number,
    onStateChange: (projectId: string, state: HarnessProjectState) => void
  ): void {
    this.stopMonitoring(project.id)
    const stored = this.loadState(project.id) ?? this.emptyState()
    stored.watcherRunning = true
    this.saveState(project.id, stored)
    const state = this.getState(project)
    const monitor: MonitorState = { interval: null, lastState: state }
    this.projects.set(project.id, monitor)
    monitor.interval = setInterval(
      () => {
        const current = this.getState(project)
        if (JSON.stringify(current) !== JSON.stringify(monitor.lastState)) {
          monitor.lastState = current
          onStateChange(project.id, current)
        }
      },
      Math.max(250, pollIntervalMs)
    )
    onStateChange(project.id, state)
  }

  stopMonitoring(projectId: string): void {
    const monitor = this.projects.get(projectId)
    if (monitor?.interval) clearInterval(monitor.interval)
    this.projects.delete(projectId)
    const stored = this.loadState(projectId)
    if (stored) {
      stored.watcherRunning = false
      this.saveState(projectId, stored)
    }
  }

  stopAll(): void {
    for (const projectId of [...this.projects.keys()]) this.stopMonitoring(projectId)
  }

  getState(project: WatchedProject): HarnessProjectState {
    const stored = this.loadState(project.id) ?? this.emptyState()
    return {
      projectId: project.id,
      hasHarness: true,
      activeSessions: stored.sessions.filter((session) => session.status === 'active'),
      taskQueue: stored.tasks,
      filePresence: stored.filePresence,
      watcherRunning: stored.watcherRunning,
      snapshots: stored.snapshots,
      recoveryRecords: stored.recoveryRecords
    }
  }

  startSession(project: WatchedProject, title: string, overview: string): HarnessSession {
    const cleanTitle = title.trim()
    if (!cleanTitle) throw new Error('Session title is required')
    const now = new Date().toISOString()
    const session: StoredSession = {
      id: randomUUID(),
      title: cleanTitle,
      overview: overview.trim(),
      startedAt: now,
      lastUpdate: now,
      statusNote: '',
      status: 'active'
    }
    this.mutate(project, (state) => state.sessions.push(session))
    this.recordEvent(project, 'session_start', session, `Started session: ${session.title}`)
    return this.toSession(session)
  }

  updateSession(
    project: WatchedProject,
    sessionId: string,
    note: string,
    done: boolean
  ): HarnessSession {
    let updated: StoredSession | undefined
    this.mutate(project, (state) => {
      updated = this.requireSession(state, sessionId)
      updated.statusNote = note.trim()
      updated.status = done ? 'done' : 'active'
      updated.lastUpdate = new Date().toISOString()
    })
    if (!updated) throw new Error('Session update failed')
    this.recordEvent(
      project,
      done ? 'session_end' : 'session_start',
      updated,
      done ? `Completed session: ${updated.title}` : `Updated session: ${updated.title}`
    )
    return this.toSession(updated)
  }

  addTask(project: WatchedProject, title: string, details: string): HarnessTask {
    const cleanTitle = title.trim()
    if (!cleanTitle) throw new Error('Task title is required')
    const task: StoredTask = {
      id: randomUUID().slice(0, 8),
      title: cleanTitle,
      details: details.trim(),
      status: 'pending',
      claimedBy: null
    }
    this.mutate(project, (state) => state.tasks.push(task))
    return task
  }

  updateTask(
    project: WatchedProject,
    taskId: string,
    action: HarnessTaskAction,
    sessionId: string
  ): HarnessTask {
    if (!sessionId.trim()) throw new Error('Session ID is required')
    let updated: StoredTask | undefined
    this.mutate(project, (state) => {
      updated = state.tasks.find((task) => task.id === taskId)
      if (!updated) throw new Error(`Task ${taskId} not found`)
      if (action === 'claim') {
        if (updated.status === 'complete') throw new Error('Completed tasks cannot be claimed')
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is already claimed by ${updated.claimedBy}`)
        }
        updated.status = 'claimed'
        updated.claimedBy = sessionId
      } else if (action === 'complete') {
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is claimed by ${updated.claimedBy}`)
        }
        updated.status = 'complete'
        updated.claimedBy = sessionId
      } else {
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is claimed by ${updated.claimedBy}`)
        }
        updated.status = 'pending'
        updated.claimedBy = null
      }
    })
    if (!updated) throw new Error('Task update failed')
    const eventType: HarnessEventType =
      action === 'claim' ? 'task_claimed' : action === 'complete' ? 'task_complete' : 'task_claimed'
    this.recordEvent(
      project,
      eventType,
      { id: sessionId, title: sessionId },
      `${action} task ${taskId}`
    )
    return updated
  }

  setFilePresence(
    project: WatchedProject,
    relativePath: string,
    sessionId: string,
    type: HarnessFilePresenceAction
  ): void {
    const cleanPath = normalizeRelativePath(relativePath)
    if (!sessionId.trim()) throw new Error('Session ID is required')
    this.mutate(project, (state) => {
      const existing = state.filePresence.find((file) => file.path === cleanPath)
      if (type === 'clear') {
        if (existing && existing.agentSession !== sessionId) {
          throw new Error(`File presence belongs to ${existing.agentSession}`)
        }
        state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
        return
      }
      if (type === 'lock' && existing && existing.agentSession !== sessionId) {
        throw new Error(`File is already present for ${existing.agentSession}`)
      }
      const next: HarnessFilePresence = {
        path: cleanPath,
        agentSession: sessionId,
        type
      }
      state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
      state.filePresence.push(next)
    })
    this.recordEvent(
      project,
      type === 'lock' ? 'file_lock' : 'file_checkout',
      { id: sessionId, title: sessionId },
      `${type} ${cleanPath}`
    )
  }

  createSnapshot(project: WatchedProject, relativePath: string): HarnessSnapshot {
    const cleanPath = normalizeRelativePath(relativePath)
    const sourcePath = resolveProjectFile(project, cleanPath)
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      throw new Error(`Project file does not exist: ${cleanPath}`)
    }
    const content = fs.readFileSync(sourcePath)
    const snapshot: HarnessSnapshot = {
      id: randomUUID(),
      relativePath: cleanPath,
      createdAt: new Date().toISOString(),
      sizeBytes: content.byteLength,
      hash: createHash('sha256').update(content).digest('hex')
    }
    const snapshotPath = this.snapshotPath(project.id, snapshot.id)
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true })
    fs.writeFileSync(snapshotPath, content, { flag: 'wx' })
    this.mutate(project, (state) => state.snapshots.push(snapshot))
    return snapshot
  }

  /**
   * Preserve the legacy API name while keeping recovery read-only: this
   * creates a recovery copy under Nexus data and never writes to `project`.
   */
  restoreSnapshot(
    project: WatchedProject,
    snapshotId: string,
    confirmed: boolean
  ): HarnessRecoveryRecord {
    if (!confirmed) throw new Error('User confirmation is required before recovery')
    const state = this.loadState(project.id) ?? this.emptyState()
    const snapshot = state.snapshots.find((item) => item.id === snapshotId)
    if (!snapshot) throw new Error(`Snapshot ${snapshotId} not found`)
    const sourcePath = this.snapshotPath(project.id, snapshot.id)
    if (!fs.existsSync(sourcePath)) throw new Error('Snapshot data is missing')
    const recoveryId = randomUUID()
    const recovery: HarnessRecoveryRecord = {
      id: recoveryId,
      snapshotId: snapshot.id,
      relativePath: snapshot.relativePath,
      recoveredAt: new Date().toISOString(),
      confirmedByUser: true,
      artifactPath: this.recoveryPath(project.id, recoveryId, snapshot.relativePath)
    }
    const artifactDir = path.dirname(recovery.artifactPath)
    fs.mkdirSync(artifactDir, { recursive: true })
    const tempPath = `${recovery.artifactPath}.${randomUUID()}.tmp`
    fs.copyFileSync(sourcePath, tempPath)
    fs.renameSync(tempPath, recovery.artifactPath)
    this.mutate(project, (next) => next.recoveryRecords.push(recovery))
    return recovery
  }

  private mutate(project: WatchedProject, mutation: (state: StoredHarnessState) => void): void {
    const state = this.loadState(project.id) ?? this.emptyState()
    mutation(state)
    state.updatedAt = new Date().toISOString()
    this.saveState(project.id, state)
  }

  private loadState(projectId: string): StoredHarnessState | null {
    const statePath = path.join(this.projectDir(projectId), 'state.json')
    if (!fs.existsSync(statePath)) return null
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<StoredHarnessState>
      return {
        ...this.emptyState(),
        ...parsed,
        sessions: parsed.sessions ?? [],
        tasks: parsed.tasks ?? [],
        filePresence: parsed.filePresence ?? [],
        snapshots: parsed.snapshots ?? [],
        recoveryRecords: parsed.recoveryRecords ?? []
      }
    } catch {
      throw new Error(`Harness state is corrupt for project ${projectId}`)
    }
  }

  private saveState(projectId: string, state: StoredHarnessState): void {
    const projectDir = this.projectDir(projectId)
    fs.mkdirSync(projectDir, { recursive: true })
    const statePath = path.join(projectDir, 'state.json')
    const tempPath = `${statePath}.${randomUUID()}.tmp`
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tempPath, statePath)
  }

  private projectDir(projectId: string): string {
    const key = createHash('sha256').update(projectId).digest('hex')
    return path.join(this.root, key)
  }

  private snapshotPath(projectId: string, snapshotId: string): string {
    return path.join(this.projectDir(projectId), 'snapshots', `${snapshotId}.bin`)
  }

  private recoveryPath(projectId: string, recoveryId: string, relativePath: string): string {
    const recoveryRoot = path.join(this.projectDir(projectId), 'recoveries', recoveryId)
    const artifactPath = path.resolve(recoveryRoot, relativePath)
    if (artifactPath !== recoveryRoot && !artifactPath.startsWith(`${recoveryRoot}${path.sep}`)) {
      throw new Error('Snapshot path is outside the Nexus recovery directory')
    }
    return artifactPath
  }

  private emptyState(): StoredHarnessState {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      sessions: [],
      tasks: [],
      filePresence: [],
      snapshots: [],
      recoveryRecords: [],
      watcherRunning: false
    }
  }

  private requireSession(state: StoredHarnessState, sessionId: string): StoredSession {
    const session = state.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)
    return session
  }

  private toSession(session: StoredSession): HarnessSession {
    return {
      id: session.id,
      title: session.title,
      startedAt: session.startedAt,
      lastUpdate: session.lastUpdate,
      statusNote: session.statusNote
    }
  }

  private recordEvent(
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

export function normalizeRelativePath(relativePath: string): string {
  const normalized = path.normalize(relativePath.trim()).replaceAll('\\', '/')
  if (
    !normalized ||
    normalized === '.' ||
    path.isAbsolute(relativePath) ||
    normalized.startsWith('../')
  ) {
    throw new Error('A relative project file path is required')
  }
  return normalized
}

function resolveProjectFile(project: WatchedProject, relativePath: string): string {
  const target = path.resolve(project.path, relativePath)
  const root = path.resolve(project.path)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Path is outside the watched project')
  }
  return target
}
