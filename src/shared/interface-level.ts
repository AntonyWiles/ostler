/**
 * How much to show (interface levels, docs/user-guide/26-how-much-to-show.md):
 * the one rule for whether a view, settings section or control is offered.
 *
 * A level hides ways in, never what the person has made: a control that holds
 * data is shown at every level (`inUse`), and a feature with its own switch
 * (Nexus AI, agents, the automation API) that is on counts as in use. Nothing
 * here deletes, disables or changes data, and the automation API and MCP never
 * read the level.
 */

export type InterfaceLevel = 'essentials' | 'standard' | 'everything'

/** Smallest first. */
export const INTERFACE_LEVELS: readonly InterfaceLevel[] = ['essentials', 'standard', 'everything']

/** Where a new install starts (config migration 37). Existing installs get 'everything'. */
export const NEW_INSTALL_LEVEL: InterfaceLevel = 'essentials'

/** What an unknown or damaged value means: never hide by accident. */
export const FALLBACK_LEVEL: InterfaceLevel = 'everything'

export function isInterfaceLevel(value: unknown): value is InterfaceLevel {
  return typeof value === 'string' && (INTERFACE_LEVELS as readonly string[]).includes(value)
}

export function normalizeInterfaceLevel(value: unknown): InterfaceLevel {
  return isInterfaceLevel(value) ? value : FALLBACK_LEVEL
}

/**
 * The lowest level each feature is offered at. `view:` keys are project views,
 * `global:` global views, `settings:` settings sections (all from the
 * navigation registry; a test checks every one is listed), and the rest are
 * controls inside a screen. A view or section whose availability has its own
 * switch (agents) is 'essentials' here: its switch alone decides.
 */
export const FEATURE_LEVELS = {
  // Global views.
  'global:home': 'essentials',
  'global:inbox': 'essentials',
  'global:search': 'essentials',
  'global:help': 'essentials',
  'global:settings': 'essentials',
  'global:agents': 'essentials',
  'global:my-work': 'standard',
  'global:timesheet': 'standard',
  'global:weekly-review': 'standard',
  'global:goals': 'standard',
  'global:contacts': 'standard',
  'global:workload': 'everything',
  'global:timeline-overview': 'everything',

  // A project's views.
  'view:overview': 'essentials',
  'view:board': 'essentials',
  'view:list': 'essentials',
  'view:calendar': 'essentials',
  'view:library': 'essentials',
  'view:archive': 'essentials',
  'view:bin': 'essentials',
  'view:agents': 'essentials',
  'view:timeline': 'standard',
  'view:milestones': 'standard',
  'view:decisions': 'standard',
  'view:files': 'standard',
  'view:matrix': 'standard',
  'view:someday': 'standard',
  'view:time-report': 'standard',
  'view:history': 'everything',
  'view:triage': 'everything',
  'view:costs': 'everything',
  'view:shopping': 'everything',

  // Settings sections. AI, Agents and Connections also show whenever they are on.
  'settings:general': 'essentials',
  'settings:projects': 'essentials',
  'settings:people': 'essentials',
  'settings:notifications': 'essentials',
  'settings:data': 'essentials',
  'settings:about': 'essentials',
  'settings:ai': 'standard',
  'settings:agents': 'everything',
  'settings:connections': 'everything',
  'settings:advanced': 'everything',

  // The project More menu. Run playbook follows the agents' switch alone.
  'more:open-in-new-window': 'standard',
  'more:plan-tasks': 'standard',
  'more:run-playbook': 'essentials',
  'more:find-replace': 'standard',
  'more:baselines': 'everything',
  'more:save-template': 'standard',
  'more:export-tasks': 'standard',
  'more:edit-in-excel': 'standard',
  'more:export-calendar': 'standard',
  'more:export-view-csv': 'standard',
  'more:share-report': 'standard',
  'more:post-update': 'everything',
  'more:timeline-slides': 'everything',

  // Pins (Pin to sidebar and Overview, in every menu that offers them) and countdowns.
  'pins:pin': 'standard',
  'pins:countdown': 'standard',

  // The task drawer. Task IDs show at every level; Fill with AI follows Nexus AI's switch.
  'task:ids': 'essentials',
  'task:fill-with-ai': 'essentials',
  'task:type': 'standard',
  'task:start-date': 'standard',
  'task:show-from': 'standard',
  'task:milestone': 'standard',
  'task:estimate': 'standard',
  'task:time-blocks': 'standard',
  'task:subtasks': 'standard',
  'task:dependencies': 'standard',
  'task:links': 'standard',
  'task:time': 'standard',
  'task:contacts': 'standard',
  'task:checklist-details': 'standard',
  'task:description-history': 'standard',
  'task:take-turns': 'standard',
  'task:keep-reminding': 'essentials',
  'task:billing': 'everything',
  'task:scores': 'everything',
  'task:github': 'everything',

  // The task's menus: its card's and the drawer's. Save as playbook follows the agents' switch.
  'task-menu:copy-task': 'essentials',
  'task-menu:save-playbook': 'essentials',
  'task-menu:save-template': 'standard',
  'task-menu:block-time': 'standard',
  'task-menu:focus': 'standard',
  'task-menu:pin-to-desktop': 'standard',
  'task-menu:wont-do': 'standard',
  'task-menu:mark-duplicate': 'everything',
  'task-menu:copy-branch-name': 'everything',

  // The Board's and the List's toolbars: saved views, and what Group by offers.
  'toolbar:saved-views': 'standard',
  'group:milestone': 'standard',
  'group:goal': 'standard',
  'group:type': 'standard',
  'group:origin': 'everything',

  // Milestones, rounds and goals.
  'milestone:release-notes': 'everything',
  // Repeat this round and Start next round; Compare rounds needs a series, which only they make.
  'milestone:rounds': 'everything',
  'goal:measure': 'standard',

  // The Library.
  'library:meeting-notes': 'standard',
  'library:line-tasks': 'standard',
  'library:live-list': 'standard',
  'library:mark-up': 'standard',

  // Calendars and time blocks.
  'calendar:year': 'essentials',
  'calendar:agenda': 'essentials',
  'calendar:print-my-week': 'essentials',
  'calendar:fill-my-day': 'standard',
  'calendar:move-to-free': 'standard',

  // Data.
  'data:export-password': 'standard',
  'data:second-backup': 'essentials',

  // Home. Countdowns, today's events and the progress card show only while
  // they hold something; their ways in carry the level (pins:countdown,
  // settings-group:calendars, settings-group:progress).
  'home:my-day': 'essentials',
  'home:projects-board': 'standard',
  'home:status-chips': 'everything',

  // The sidebar. Pinned shows only while something is pinned (pins:pin); a
  // project's icon shows at every level.
  'sidebar:areas': 'standard',
  'sidebar:project-icon': 'essentials',

  // Groups inside Settings.
  'settings-group:snip': 'standard',
  'settings-group:progress': 'standard',
  'settings-group:calendars': 'standard',
  'settings-group:areas': 'standard',
  'settings-group:project-templates': 'standard',
  'settings-group:task-templates': 'standard',
  'settings-group:days-off': 'standard',
  'settings-group:focus': 'standard',

  // Groups inside Project settings.
  'project-settings:stage': 'standard',
  'project-settings:estimates': 'standard',
  'project-settings:task-types': 'standard',
  'project-settings:fields': 'standard',
  'project-settings:budget': 'everything',
  'project-settings:github': 'everything',
  'project-settings:rules': 'everything',
  'project-settings:status-reminder': 'everything',
  'project-settings:triage': 'everything'
} as const satisfies Record<string, InterfaceLevel>

export type LevelledFeature = keyof typeof FEATURE_LEVELS

function rank(level: InterfaceLevel): number {
  return INTERFACE_LEVELS.indexOf(level)
}

/** The lowest level `feature` is offered at; an unlisted key is offered everywhere. */
export function levelOf(feature: string): InterfaceLevel {
  return (FEATURE_LEVELS as Record<string, InterfaceLevel>)[feature] ?? 'essentials'
}

/**
 * Whether `feature` is offered at `level`. `inUse` (it holds data, or its own
 * switch is on) always shows it.
 */
export function isShownAt(level: InterfaceLevel, feature: string, inUse = false): boolean {
  return inUse || rank(levelOf(feature)) <= rank(level)
}

/** Whether `level` hides anything that `than` shows. */
export function isBelow(level: InterfaceLevel, than: InterfaceLevel): boolean {
  return rank(level) < rank(than)
}

/** The next level up, or null at Everything. */
export function nextLevel(level: InterfaceLevel): InterfaceLevel | null {
  return INTERFACE_LEVELS[rank(level) + 1] ?? null
}
