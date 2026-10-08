import {
  isProjectViewId,
  isSettingsSectionId,
  resolveSettingsSection,
  type ProjectViewId,
  type SettingsSectionId
} from './registry'

/**
 * Typed builders for the app's internal paths (information-architecture.md,
 * "Routes"), and the parser the redirects use. Every link and `navigate`
 * builds its path here, so a route changes in one place.
 */

type Params = Record<string, string | null | undefined>

function withQuery(path: string, params?: Params): string {
  if (!params) return path
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, value)
  }
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

export function homePath(): string {
  return '/home'
}

export function inboxPath(): string {
  return '/inbox'
}

/** The search page (P5.7), with its words and, optionally, a type and project. */
export function searchPath(query?: string, params?: Params): string {
  return withQuery('/search', { q: query, ...params })
}

/**
 * A project's workspace. Without a view it opens the project's last view
 * (or Overview). `params` carry a view's own hand-offs, such as the Library's
 * `item` and `new`, or the Files view's `rootLabel` and `rootPath`.
 */
export function projectPath(projectId: string, view?: ProjectViewId, params?: Params): string {
  const base = `/projects/${encodeURIComponent(projectId)}`
  return withQuery(view ? `${base}/${view}` : base, params)
}

/** The project's last view with this task's drawer open. */
export function taskPath(projectId: string, taskId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`
}

/** A user guide page (P8.1), or the guide's first page. */
export function helpPath(page?: string): string {
  return page ? `/help/${encodeURIComponent(page)}` : '/help'
}

export function settingsPath(section?: SettingsSectionId): string {
  return section ? `/settings/${section}` : '/settings'
}

/** What a current path points at. */
export type AppLocation =
  | { kind: 'home' }
  | { kind: 'inbox' }
  | { kind: 'search' }
  | { kind: 'project'; projectId: string; view: ProjectViewId | null }
  | { kind: 'task'; projectId: string; taskId: string }
  | { kind: 'settings'; section: SettingsSectionId | null }
  | { kind: 'help'; page: string | null }

/** Reads a current (non-legacy) path. Unknown paths give null. */
export function parseAppPath(pathname: string): AppLocation | null {
  const parts = pathname.split('/').filter(Boolean).map(safeDecode)
  if (parts.length === 1 && parts[0] === 'home') return { kind: 'home' }
  if (parts.length === 1 && parts[0] === 'inbox') return { kind: 'inbox' }
  if (parts.length === 1 && parts[0] === 'search') return { kind: 'search' }
  if (parts[0] === 'help' && parts.length <= 2) return { kind: 'help', page: parts[1] ?? null }
  if (parts[0] === 'settings' && parts.length <= 2) {
    const section = parts[1] ?? null
    if (section !== null && !isSettingsSectionId(section)) return null
    return { kind: 'settings', section }
  }
  if (parts[0] === 'projects' && parts[1]) {
    const projectId = parts[1]
    if (parts.length === 2) return { kind: 'project', projectId, view: null }
    if (parts.length === 3 && isProjectViewId(parts[2]))
      return { kind: 'project', projectId, view: parts[2] }
    if (parts.length === 4 && parts[2] === 'tasks' && parts[3])
      return { kind: 'task', projectId, taskId: parts[3] }
  }
  return null
}

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/**
 * The old Planning page's view ids and where each one lives now. Portfolio
 * became Home's Projects section and Today became Overview.
 */
const LEGACY_PLANNING_VIEWS: Record<string, ProjectViewId | 'home'> = {
  portfolio: 'home',
  today: 'overview',
  board: 'board',
  milestones: 'milestones',
  decisions: 'decisions',
  archive: 'archive',
  bin: 'bin'
}

/** The old project page's tabs. */
const LEGACY_PROJECT_TABS: Record<string, ProjectViewId> = {
  overview: 'overview',
  code: 'files',
  library: 'library'
}

/**
 * Where an old path lands now: `/` (with or without `?project=&view=&item=`
 * and the Library's `?agentPlan=&sources=` hand-off), `/project/:id?tab=…`
 * and `/settings?tab=…`. Null when the path is not an old one. Kept until
 * P10.1 (information-architecture.md, "Routes").
 */
export function legacyRedirect(pathname: string, search: string): string | null {
  const query = new URLSearchParams(search)
  const path = pathname.replace(/\/+$/, '') || '/'

  if (path === '/') {
    const projectId = query.get('project')
    if (!projectId) return homePath()
    const item = query.get('item')
    const agentPlan = query.get('agentPlan')
    if (agentPlan) {
      // The plan wizard opens over Milestones, where its goal lives.
      return projectPath(projectId, 'milestones', {
        agentPlan,
        sources: query.get('sources')
      })
    }
    if (item) return taskPath(projectId, item)
    const view = LEGACY_PLANNING_VIEWS[query.get('view') ?? '']
    if (view === 'home') return homePath()
    return projectPath(projectId, view)
  }

  const project = /^\/project\/([^/]+)$/.exec(path)
  if (project) {
    const projectId = safeDecode(project[1])
    const view = LEGACY_PROJECT_TABS[query.get('tab') ?? '']
    if (view === 'library') {
      return projectPath(projectId, view, { item: query.get('item'), new: query.get('new') })
    }
    if (view === 'files') {
      return projectPath(projectId, view, {
        rootLabel: query.get('rootLabel'),
        rootPath: query.get('rootPath')
      })
    }
    return projectPath(projectId, view)
  }

  if (path === '/settings' && query.has('tab')) {
    return settingsPath(resolveSettingsSection(query.get('tab')) ?? undefined)
  }

  // A settings tab from before P3.3 (`/settings/harness`).
  const oldSection = /^\/settings\/([^/]+)$/.exec(path)?.[1]
  if (oldSection && !isSettingsSectionId(oldSection)) {
    const section = resolveSettingsSection(oldSection)
    if (section) return settingsPath(section)
  }

  return null
}
