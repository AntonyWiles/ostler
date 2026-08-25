import type { HarnessFilePresence, WatchedProject } from '@shared/nexus-api'
import type { HarnessContext } from './context'
import { normalizeRelativePath, type HarnessFilePresenceAction } from './types'

/** Emergency override: clears a file lock/checkout regardless of who owns it. */
export function forceClearFilePresence(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string
): void {
  const cleanPath = normalizeRelativePath(relativePath)
  ctx.mutate(project, (state) => {
    state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
  })
  ctx.recordEvent(
    project,
    'file_checkout',
    { id: 'human', title: 'human' },
    `force-clear ${cleanPath}`
  )
}

export function setFilePresence(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string,
  sessionId: string,
  type: HarnessFilePresenceAction
): void {
  const cleanPath = normalizeRelativePath(relativePath)
  if (!sessionId.trim()) throw new Error('Session ID is required')
  ctx.mutate(project, (state) => {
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
  ctx.recordEvent(
    project,
    type === 'lock' ? 'file_lock' : 'file_checkout',
    { id: sessionId, title: sessionId },
    `${type} ${cleanPath}`
  )
}
