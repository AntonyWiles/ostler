import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import {
  Archive,
  Bot,
  FolderCode,
  House,
  Inbox,
  LayoutDashboard,
  Library,
  Milestone,
  Scale,
  Settings,
  SquareKanban,
  Trash2,
  type LucideIcon
} from '../ui/icons'
import type { ProjectViewProps } from './view-props'

/**
 * The single list of views (roadmap rule 8, information-architecture.md "One
 * registry"). The sidebar, the project tabs and More menu, the command
 * palette, the Ctrl+1–9 shortcuts, the paths and the "last view" memory all
 * read it. Nothing else may hold a list of views or settings sections.
 */

/** What a view's availability may depend on, and nothing else (`useFeatures`). */
export interface ViewContext {
  /** The project has a linked folder (D4). Always false for global views. */
  hasFolder: boolean
  /** "Use AI agents" is on: `config.harness.enabled` (D10). */
  agents: boolean
  /** Nexus AI is set up: a model plus a key, or a keyless local provider. */
  ai: boolean
}

export interface ViewDefinition<Props = object> {
  /** Stable: used in paths and saved state. */
  id: string
  scope: 'global' | 'project'
  /** The glossary word. */
  label: string
  icon: LucideIcon
  order: number
  /**
   * Project views: a tab, or an entry in the project's More menu. Global
   * views: 'tab' is the sidebar.
   */
  placement: 'tab' | 'more'
  /** A shortcut id from `shortcuts.ts`. Project tabs get Ctrl+1–9 by position. */
  shortcut?: string
  /** Extra words the command palette matches. */
  keywords?: string[]
  isAvailable(ctx: ViewContext): boolean
  /** Lazy, so Files (and Monaco) load only when opened. Absent: no page of its own. */
  element?: LazyExoticComponent<ComponentType<Props>>
}

const always = () => true

/** A named export as a lazy component. */
function lazyView<Props>(
  load: () => Promise<Record<string, ComponentType<Props>>>,
  name: string
): LazyExoticComponent<ComponentType<Props>> {
  return lazy(() => load().then((module) => ({ default: module[name] })))
}

/**
 * Sidebar entries with an order below this sit above the Projects list; the
 * rest sit below it.
 */
export const SIDEBAR_PROJECTS_ORDER = 50

export const GLOBAL_VIEWS = [
  {
    id: 'home',
    scope: 'global',
    label: 'Home',
    icon: House,
    order: 10,
    placement: 'tab',
    shortcut: 'go-home',
    keywords: ['start', 'portfolio', 'needs you'],
    isAvailable: always
  },
  {
    id: 'inbox',
    scope: 'global',
    label: 'Inbox',
    icon: Inbox,
    order: 20,
    placement: 'tab',
    shortcut: 'go-inbox',
    keywords: ['notifications', 'updates'],
    // Registered so its place and shortcut are fixed; P5.6 builds it.
    isAvailable: () => false
  },
  {
    // A sidebar entry that opens a project's Agents view; it has no page of
    // its own.
    id: 'agents',
    scope: 'global',
    label: 'Agents',
    icon: Bot,
    order: 80,
    placement: 'tab',
    keywords: ['queue', 'sessions', 'harness'],
    isAvailable: (ctx: ViewContext) => ctx.agents
  },
  {
    id: 'settings',
    scope: 'global',
    label: 'Settings',
    icon: Settings,
    order: 90,
    placement: 'tab',
    shortcut: 'settings',
    keywords: ['preferences', 'options'],
    isAvailable: always
  }
] as const satisfies readonly ViewDefinition[]

export const PROJECT_VIEWS = [
  {
    id: 'overview',
    scope: 'project',
    label: 'Overview',
    icon: LayoutDashboard,
    order: 1,
    placement: 'tab',
    keywords: ['today', 'brief', 'summary', 'needs a decision'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(
      () => import('../views/workspace/OverviewTab'),
      'OverviewTab'
    )
  },
  {
    id: 'board',
    scope: 'project',
    label: 'Board',
    icon: SquareKanban,
    order: 2,
    placement: 'tab',
    keywords: ['kanban', 'tasks', 'columns'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(() => import('../views/workspace/BoardTab'), 'BoardTab')
  },
  {
    id: 'milestones',
    scope: 'project',
    label: 'Milestones',
    icon: Milestone,
    order: 6,
    placement: 'tab',
    keywords: ['goals', 'readiness'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(
      () => import('../views/workspace/MilestonesTab'),
      'MilestonesTab'
    )
  },
  {
    id: 'library',
    scope: 'project',
    label: 'Library',
    icon: Library,
    order: 7,
    placement: 'tab',
    keywords: ['briefs', 'documents', 'notes', 'links'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(() => import('../views/workspace/LibraryTab'), 'LibraryTab')
  },
  {
    id: 'decisions',
    scope: 'project',
    label: 'Decisions',
    icon: Scale,
    order: 8,
    placement: 'tab',
    keywords: ['decision log'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(
      () => import('../views/workspace/DecisionsTab'),
      'DecisionsTab'
    )
  },
  {
    id: 'files',
    scope: 'project',
    label: 'Files',
    icon: FolderCode,
    order: 9,
    placement: 'tab',
    keywords: ['code', 'editor', 'git'],
    isAvailable: (ctx: ViewContext) => ctx.hasFolder,
    element: lazyView<ProjectViewProps>(() => import('../views/workspace/FilesTab'), 'FilesTab')
  },
  {
    id: 'agents',
    scope: 'project',
    label: 'Agents',
    icon: Bot,
    order: 10,
    placement: 'tab',
    keywords: ['queue', 'sessions', 'harness', 'review'],
    isAvailable: (ctx: ViewContext) => ctx.agents && ctx.hasFolder,
    element: lazyView<ProjectViewProps>(() => import('../views/workspace/AgentsTab'), 'AgentsTab')
  },
  {
    id: 'archive',
    scope: 'project',
    label: 'Archive',
    icon: Archive,
    order: 20,
    placement: 'more',
    keywords: ['archived tasks'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(() => import('../views/workspace/ArchiveTab'), 'ArchiveTab')
  },
  {
    id: 'bin',
    scope: 'project',
    label: 'Recycle bin',
    icon: Trash2,
    order: 21,
    placement: 'more',
    keywords: ['deleted', 'trash', 'restore'],
    isAvailable: always,
    element: lazyView<ProjectViewProps>(
      () => import('../views/workspace/ArchiveTab'),
      'RecycleBinTab'
    )
  }
] as const satisfies readonly ViewDefinition<ProjectViewProps>[]

/**
 * Settings sections: today's tabs, in today's order, until P3.3 reorganises
 * them. SettingsView renders each section's content itself.
 */
export const SETTINGS_SECTIONS = [
  section('projects', 'Projects', 10, ['folders', 'colour', 'remove']),
  section('appearance', 'Appearance', 20, ['theme', 'density', 'accent', 'dark', 'light']),
  section('ai', 'Ai', 30, ['provider', 'model', 'key']),
  section('watcher', 'Watcher', 40, ['file activity']),
  section('harness', 'Harness', 50, ['agents', 'automation', 'token']),
  section('notifications', 'Notifications', 60),
  section('git', 'Git', 70),
  section('database', 'Database', 80, ['backups', 'restore', 'size']),
  section('about', 'About', 90, ['version', 'diagnostics'])
] as const

function section<Id extends string>(id: Id, label: string, order: number, keywords?: string[]) {
  return {
    id,
    scope: 'global',
    label,
    icon: Settings,
    order,
    placement: 'tab',
    keywords,
    isAvailable: always
  } as const satisfies ViewDefinition
}

export type GlobalViewId = (typeof GLOBAL_VIEWS)[number]['id']
export type ProjectViewId = (typeof PROJECT_VIEWS)[number]['id']
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']
export type ProjectViewDefinition = (typeof PROJECT_VIEWS)[number]

/** The first view of a project, and where an unavailable view falls back to. */
export const DEFAULT_PROJECT_VIEW: ProjectViewId = 'overview'
export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'projects'

function byOrder<T extends { order: number }>(views: readonly T[]): T[] {
  return [...views].sort((a, b) => a.order - b.order)
}

/** The project views available in `ctx` with this placement, in order. */
export function projectViews(
  ctx: ViewContext,
  placement: 'tab' | 'more' = 'tab'
): ProjectViewDefinition[] {
  return byOrder(PROJECT_VIEWS).filter(
    (view) => view.placement === placement && view.isAvailable(ctx)
  )
}

/** Every available project view, tabs first. */
export function allProjectViews(ctx: ViewContext): ProjectViewDefinition[] {
  return [...projectViews(ctx, 'tab'), ...projectViews(ctx, 'more')]
}

export function globalViews(ctx: ViewContext): (typeof GLOBAL_VIEWS)[number][] {
  return byOrder(GLOBAL_VIEWS).filter((view) => view.isAvailable(ctx))
}

export function settingsSections(): (typeof SETTINGS_SECTIONS)[number][] {
  return byOrder(SETTINGS_SECTIONS)
}

export function findProjectView(id: string | null | undefined): ProjectViewDefinition | undefined {
  return PROJECT_VIEWS.find((view) => view.id === id)
}

export function isProjectViewId(id: string | null | undefined): id is ProjectViewId {
  return findProjectView(id) !== undefined
}

export function isSettingsSectionId(id: string | null | undefined): id is SettingsSectionId {
  return SETTINGS_SECTIONS.some((entry) => entry.id === id)
}

/** `id` if it is a project view available in `ctx`, else the default view. */
export function availableProjectView(
  id: string | null | undefined,
  ctx: ViewContext
): ProjectViewId {
  const view = findProjectView(id)
  return view && view.isAvailable(ctx) ? view.id : DEFAULT_PROJECT_VIEW
}
