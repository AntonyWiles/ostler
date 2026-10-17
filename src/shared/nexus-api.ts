/**
 * Nexus Dashboard — IPC Contract
 *
 * This file is the SINGLE SOURCE OF TRUTH for all communication between the
 * Electron main process and the sandboxed renderer. Both sides import these types.
 *
 * Rules:
 * - Every IPC method returns Result<T> — never raw exceptions across the bridge.
 * - Event subscriptions return an unsubscribe function.
 * - The renderer has NO direct Node.js or filesystem access.
 */

export * from './nexus-api/common-types'
export * from './nexus-api/project-types'
export * from './nexus-api/harness-types'
export * from './nexus-api/history-types'
export * from './nexus-api/planning-types'
export * from './nexus-api/field-types'
export * from './nexus-api/time-types'
export * from './nexus-api/focus-types'
export * from './nexus-api/progress-types'
export * from './nexus-api/people-types'
export * from './nexus-api/days-off-types'
export * from './nexus-api/calendar-types'
export * from './nexus-api/time-block-types'
export * from './nexus-api/home-types'
export * from './nexus-api/briefing-types'
export * from './nexus-api/search-types'
export * from './nexus-api/item-link-types'
export * from './nexus-api/pin-types'
export * from './status-updates'
export * from './goal-measures'
export * from './personal-goals'
export * from './contacts'
export * from './nexus-api/ask-types'
export * from './nexus-api/activity-types'
export * from './nexus-api/ai-types'
export * from './nexus-api/config-types'
export * from './nexus-api/appearance-types'
export * from './nexus-api/locale-types'
export * from './nexus-api/desktop-types'
export * from './nexus-api/update-types'
export * from './nexus-api/library-types'
export * from './nexus-api/backup-types'
export * from './nexus-api/template-types'
export * from './nexus-api/import-types'
export * from './nexus-api/github-types'
export * from './nexus-api/report-types'
export * from './nexus-api/rule-types'
export * from './nexus-api/task-template-types'
export * from './nexus-api/task-type-types'
export * from './nexus-api/ipc-types'
export * from './nexus-ai-prompts'
export * from './chat-proposals'
