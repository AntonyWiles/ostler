import { createElement, lazy, useState, type ComponentType } from 'react'
import {
  Archive,
  BookOpen,
  Bot,
  CalendarDays,
  ChartGantt,
  FolderCode,
  House,
  Inbox,
  LayoutDashboard,
  Library,
  List,
  Milestone,
  Scale,
  Search,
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
  element?: ComponentType<Props>
  /** Loads the view's code without rendering it (P9.1: warmed after the first screen). */
  preload?: () => Promise<unknown>
}

const always = () => true

/**
 * A named export as a view that loads its code on first use, with `preload`
 * beside it (P9.1). Once the code is in (warmed after the first screen, or
 * opened before), the view renders straight away: a lazy component suspends
 * on its first render even when its module is already loaded, and React then
 * holds the spinner for about 300 ms. Each mount picks one of the two and
 * keeps it, so a view never remounts because its code arrived.
 */
function lazyView<Props extends object>(
  load: () => Promise<Record<string, ComponentType<Props>>>,
  name: string
): {
  element: ComponentType<Props>
  preload: () => Promise<unknown>
} {
  let loaded: ComponentType<Props> | null = null
  const preload = () =>
    load().then((module) => {
      loaded = module[name]
      return module
    })
  const Lazy = lazy(() => preload().then((module) => ({ default: module[name] })))
  function View(props: Props) {
    const [Component] = useState<ComponentType<Props>>(() => loaded ?? Lazy)
    return createElement(Component, props)
  }
  View.displayName = `View(${name})`
  return { element: View, preload }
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
    keywords: ['notifications', 'updates', 'reminders', 'unread'],
    isAvailable: always
  },
  {
    // Reached from the command palette ("See all results") and Ctrl+K's
    // "Go to"; the sidebar's search box opens the palette instead.
    id: 'search',
    scope: 'global',
    label: 'Search',
    icon: Search,
    order: 30,
    placement: 'more',
    keywords: ['find', 'results', 'comments', 'decisions', 'library'],
    isAvailable: always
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
    // The user guide (P8.1), opened from the sidebar's Help menu and the
    // command palette; it has no sidebar entry of its own.
    id: 'help',
    scope: 'global',
    label: 'User guide',
    icon: BookOpen,
    order: 85,
    placement: 'more',
    keywords: ['help', 'documentation', 'how to', 'manual', 'guide'],
    isAvailable: always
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/OverviewTab'), 'OverviewTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/BoardTab'), 'BoardTab')
  },
  {
    id: 'list',
    scope: 'project',
    label: 'List',
    icon: List,
    order: 3,
    placement: 'tab',
    keywords: ['table', 'tasks', 'rows', 'spreadsheet'],
    isAvailable: always,
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/ListTab'), 'ListTab')
  },
  {
    id: 'calendar',
    scope: 'project',
    label: 'Calendar',
    icon: CalendarDays,
    order: 4,
    placement: 'tab',
    keywords: ['dates', 'due', 'month', 'week', 'schedule'],
    isAvailable: always,
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/CalendarTab'), 'CalendarTab')
  },
  {
    id: 'timeline',
    scope: 'project',
    label: 'Timeline',
    icon: ChartGantt,
    order: 5,
    placement: 'tab',
    keywords: ['gantt', 'schedule', 'dependencies', 'plan', 'dates'],
    isAvailable: always,
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/TimelineTab'), 'TimelineTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/MilestonesTab'), 'MilestonesTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/LibraryTab'), 'LibraryTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/DecisionsTab'), 'DecisionsTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/FilesTab'), 'FilesTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/AgentsTab'), 'AgentsTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/ArchiveTab'), 'ArchiveTab')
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
    ...lazyView<ProjectViewProps>(() => import('../views/workspace/ArchiveTab'), 'RecycleBinTab')
  }
] as const satisfies readonly ViewDefinition<ProjectViewProps>[]

/**
 * Settings sections (information-architecture.md, "Settings"). SettingsView
 * renders each section's content; this list decides which exist and in what
 * order.
 */
export const SETTINGS_SECTIONS = [
  section('general', 'General', 10, ['appearance', 'theme', 'density', 'accent', 'start-up']),
  section('projects', 'Projects', 20, ['folders', 'colour', 'archive', 'remove']),
  section('people', 'People', 30, ['me', 'assignees', 'assign', 'team']),
  section('notifications', 'Notifications', 40, ['alerts']),
  section('ai', 'AI', 50, ['provider', 'model', 'key', 'set up AI']),
  section('agents', 'Agents', 60, ['harness', 'automation API', 'connected agents', 'tokens']),
  section('data', 'Data', 70, ['database', 'backups', 'restore', 'size']),
  section('advanced', 'Advanced', 80, ['file activity', 'watcher', 'git', 'ports', 'developer']),
  section('about', 'About', 90, ['version', 'diagnostics'])
] as const

function section<Id extends string>(
  id: Id,
  label: string,
  order: number,
  keywords?: string[],
  isAvailable: (ctx: ViewContext) => boolean = always
) {
  return {
    id,
    scope: 'global',
    label,
    icon: Settings,
    order,
    placement: 'tab',
    keywords,
    isAvailable
  } as const satisfies ViewDefinition
}

/**
 * Settings tabs before P3.3, mapped to the section that holds them now, so
 * old links (`/settings/harness`, `?tab=database`) still land. Kept until P10.1.
 */
export const LEGACY_SETTINGS_SECTIONS: Record<string, SettingsSectionId> = {
  appearance: 'general',
  watcher: 'advanced',
  git: 'advanced',
  harness: 'agents',
  database: 'data'
}

export type GlobalViewId = (typeof GLOBAL_VIEWS)[number]['id']
export type ProjectViewId = (typeof PROJECT_VIEWS)[number]['id']
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']
export type ProjectViewDefinition = (typeof PROJECT_VIEWS)[number]

/** The first view of a project, and where an unavailable view falls back to. */
export const DEFAULT_PROJECT_VIEW: ProjectViewId = 'overview'
export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'general'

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

/** Global views: the sidebar's ('tab', the default), or every one ('all'). */
export function globalViews(
  ctx: ViewContext,
  placement: 'tab' | 'all' = 'tab'
): (typeof GLOBAL_VIEWS)[number][] {
  return byOrder(GLOBAL_VIEWS).filter(
    (view) => (placement === 'all' || view.placement === placement) && view.isAvailable(ctx)
  )
}

/** The settings sections available in `ctx`, in order. */
export function settingsSections(ctx: ViewContext): (typeof SETTINGS_SECTIONS)[number][] {
  return byOrder(SETTINGS_SECTIONS).filter((entry) => entry.isAvailable(ctx))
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

/** A section id, an old tab's id mapped to its section, or null. */
export function resolveSettingsSection(id: string | null | undefined): SettingsSectionId | null {
  if (isSettingsSectionId(id)) return id
  return (id && LEGACY_SETTINGS_SECTIONS[id]) || null
}

/** `id` if it is a project view available in `ctx`, else the default view. */
export function availableProjectView(
  id: string | null | undefined,
  ctx: ViewContext
): ProjectViewId {
  const view = findProjectView(id)
  return view && view.isAvailable(ctx) ? view.id : DEFAULT_PROJECT_VIEW
}
