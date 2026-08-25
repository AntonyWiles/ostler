import * as fs from 'fs'
import * as path from 'path'
import { createHash, randomUUID } from 'crypto'
import type { HarnessRecoveryRecord, HarnessSnapshot, WatchedProject } from '@shared/nexus-api'
import type { HarnessContext } from './context'
import { emptyState, normalizeRelativePath, resolveProjectFile } from './types'

export function createSnapshot(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string
): HarnessSnapshot {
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
  const snapshotPath = ctx.snapshotPath(project.id, snapshot.id)
  fs.mkdirSync(path.dirname(snapshotPath), { recursive: true })
  fs.writeFileSync(snapshotPath, content, { flag: 'wx' })
  ctx.mutate(project, (state) => state.snapshots.push(snapshot))
  return snapshot
}

/**
 * Preserve the legacy API name while keeping recovery read-only: this
 * creates a recovery copy under Nexus data and never writes to `project`.
 */
export function restoreSnapshot(
  ctx: HarnessContext,
  project: WatchedProject,
  snapshotId: string,
  confirmed: boolean
): HarnessRecoveryRecord {
  if (!confirmed) throw new Error('User confirmation is required before recovery')
  const state = ctx.loadState(project.id) ?? emptyState()
  const snapshot = state.snapshots.find((item) => item.id === snapshotId)
  if (!snapshot) throw new Error(`Snapshot ${snapshotId} not found`)
  const sourcePath = ctx.snapshotPath(project.id, snapshot.id)
  if (!fs.existsSync(sourcePath)) throw new Error('Snapshot data is missing')
  const recoveryId = randomUUID()
  const recovery: HarnessRecoveryRecord = {
    id: recoveryId,
    snapshotId: snapshot.id,
    relativePath: snapshot.relativePath,
    recoveredAt: new Date().toISOString(),
    confirmedByUser: true,
    artifactPath: ctx.recoveryPath(project.id, recoveryId, snapshot.relativePath)
  }
  const artifactDir = path.dirname(recovery.artifactPath)
  fs.mkdirSync(artifactDir, { recursive: true })
  const tempPath = `${recovery.artifactPath}.${randomUUID()}.tmp`
  fs.copyFileSync(sourcePath, tempPath)
  fs.renameSync(tempPath, recovery.artifactPath)
  ctx.mutate(project, (next) => next.recoveryRecords.push(recovery))
  return recovery
}
