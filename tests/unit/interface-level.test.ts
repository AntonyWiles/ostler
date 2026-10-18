import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONFIG_MIGRATIONS, ConfigStore } from '../../electron/config-store'
import {
  FEATURE_LEVELS,
  INTERFACE_LEVELS,
  NEW_INSTALL_LEVEL,
  type InterfaceLevel,
  type LevelledFeature,
  isBelow,
  isInterfaceLevel,
  isShownAt,
  levelOf,
  nextLevel,
  normalizeInterfaceLevel
} from '../../src/shared/interface-level'

describe('the interface-level rule', () => {
  it('orders the levels smallest first', () => {
    expect(INTERFACE_LEVELS).toEqual(['essentials', 'standard', 'everything'])
    expect(nextLevel('essentials')).toBe('standard')
    expect(nextLevel('standard')).toBe('everything')
    expect(nextLevel('everything')).toBeNull()
    expect(isBelow('essentials', 'everything')).toBe(true)
    expect(isBelow('everything', 'standard')).toBe(false)
  })

  it('offers a feature at its own level and above', () => {
    expect(levelOf('view:timeline')).toBe('standard')
    expect(isShownAt('essentials', 'view:timeline')).toBe(false)
    expect(isShownAt('standard', 'view:timeline')).toBe(true)
    expect(isShownAt('everything', 'view:timeline')).toBe(true)
    expect(isShownAt('standard', 'view:costs')).toBe(false)
    expect(isShownAt('everything', 'view:costs')).toBe(true)
    expect(isShownAt('essentials', 'view:board')).toBe(true)
  })

  it('always shows a feature that is in use', () => {
    expect(isShownAt('essentials', 'task:dependencies', true)).toBe(true)
    expect(isShownAt('essentials', 'view:costs', true)).toBe(true)
  })

  it('offers an unlisted feature everywhere', () => {
    expect(levelOf('something:new')).toBe('essentials')
    expect(isShownAt('essentials', 'something:new')).toBe(true)
  })

  it('shows everything at Everything', () => {
    for (const feature of Object.keys(FEATURE_LEVELS))
      expect(isShownAt('everything', feature)).toBe(true)
  })

  it('reads an unknown or damaged value as Everything, never hiding by accident', () => {
    expect(isInterfaceLevel('standard')).toBe(true)
    expect(isInterfaceLevel('advanced')).toBe(false)
    expect(normalizeInterfaceLevel('standard')).toBe('standard')
    expect(normalizeInterfaceLevel('advanced')).toBe('everything')
    expect(normalizeInterfaceLevel(undefined)).toBe('everything')
    expect(normalizeInterfaceLevel(3)).toBe('everything')
  })
})

/**
 * The finished table: each feature the next pass added has its level, and
 * the user's page names every Standard and Everything feature under its level.
 */
describe('the level of every feature', () => {
  const decided: Record<string, InterfaceLevel> = {
    'more:baselines': 'everything',
    'more:run-playbook': 'essentials',
    'task-menu:save-playbook': 'essentials',
    'task:fill-with-ai': 'essentials',
    'more:open-in-new-window': 'standard',
    'task-menu:pin-to-desktop': 'standard',
    'pins:countdown': 'standard',
    'task-menu:focus': 'standard',
    'task:type': 'standard',
    'project-settings:task-types': 'standard',
    'group:type': 'standard',
    'task:ids': 'essentials',
    'task-menu:copy-branch-name': 'everything',
    'milestone:release-notes': 'everything',
    'milestone:rounds': 'everything',
    'task:take-turns': 'standard',
    'task:checklist-details': 'standard',
    'task:description-history': 'standard',
    'task-menu:copy-task': 'essentials',
    'settings-group:snip': 'standard',
    'library:mark-up': 'standard',
    'library:meeting-notes': 'standard',
    'library:line-tasks': 'standard',
    'library:live-list': 'standard',
    'calendar:year': 'essentials',
    'calendar:agenda': 'essentials',
    'calendar:print-my-week': 'essentials',
    'settings-group:days-off': 'standard',
    'settings-group:calendars': 'standard',
    'calendar:fill-my-day': 'standard',
    'calendar:move-to-free': 'standard',
    'sidebar:areas': 'standard',
    'sidebar:project-icon': 'essentials',
    'home:projects-board': 'standard',
    'goal:measure': 'standard',
    'task:billing': 'everything',
    'data:export-password': 'standard',
    'settings-group:progress': 'standard',
    'data:second-backup': 'essentials',
    'task:keep-reminding': 'essentials'
  }

  it('sets the level the finish pass decided for each feature', () => {
    for (const [feature, level] of Object.entries(decided))
      expect(FEATURE_LEVELS[feature as LevelledFeature], feature).toBe(level)
  })

  /** What the page calls each Standard and Everything feature. */
  const ON_THE_PAGE: Record<string, string> = {
    'global:my-work': 'My work',
    'global:timesheet': 'the Timesheet',
    'global:weekly-review': 'the Weekly review',
    'global:goals': 'Goals',
    'global:contacts': 'Contacts',
    'global:workload': 'Workload',
    'global:timeline-overview': 'the Timeline across projects',
    'view:timeline': 'the Timeline',
    'view:milestones': 'Milestones',
    'view:decisions': 'Decisions',
    'view:files': 'Files',
    'view:matrix': 'the Matrix',
    'view:someday': 'Someday',
    'view:time-report': 'the Time report',
    'view:history': 'History',
    'view:triage': 'Triage',
    'view:costs': 'Costs',
    'view:shopping': 'the Shopping list',
    'settings:ai': 'Nexus AI',
    'settings:agents': 'Settings › Agents',
    'settings:connections': 'Connections',
    'settings:advanced': 'Advanced',
    'more:open-in-new-window': 'Open in new window',
    'more:plan-tasks': 'Plan several tasks',
    'more:find-replace': 'Find and replace',
    'more:baselines': 'baselines',
    'more:save-template': 'Save as template',
    'more:export-tasks': 'Export all tasks',
    'more:edit-in-excel': 'Edit in Excel',
    'more:export-calendar': 'Export to calendar file',
    'more:export-view-csv': 'Export this view to CSV',
    'more:share-report': 'Share as a web page',
    'more:post-update': 'status updates',
    'more:timeline-slides': 'Export to PowerPoint slide',
    'pins:pin': 'Pin to sidebar',
    'pins:countdown': 'Show as countdown',
    'task:type': 'task types',
    'task:start-date': 'start dates',
    'task:show-from': 'show-from dates',
    'task:milestone': "a task's milestone",
    'task:estimate': 'estimates',
    'task:time-blocks': 'time blocks',
    'task:subtasks': 'subtasks',
    'task:dependencies': 'dependencies',
    'task:links': 'links between tasks',
    'task:time': 'time tracking',
    'task:contacts': "a task's contacts",
    'task:checklist-details': 'dates and people on checklist items',
    'task:description-history': 'Description history',
    'task:take-turns': 'Take turns',
    'task:billing': 'billing',
    'task:scores': 'idea scores',
    'task:github': 'GitHub',
    'task-menu:save-template': 'Save as template',
    'task-menu:block-time': 'Block time',
    'task-menu:focus': 'Focus',
    'task-menu:pin-to-desktop': 'Pin to desktop',
    'task-menu:wont-do': "Won't do",
    'task-menu:mark-duplicate': 'Mark as duplicate',
    'task-menu:copy-branch-name': 'Copy branch name',
    'toolbar:saved-views': 'saved views',
    'group:milestone': 'grouping by milestone',
    'group:goal': 'goal',
    'group:type': 'or type',
    'group:origin': 'grouping by origin',
    'milestone:release-notes': 'Write release notes',
    'milestone:rounds': 'Repeat this round, Start next round and Compare rounds',
    'goal:measure': "a goal's measure",
    'library:meeting-notes': 'meeting notes',
    'library:line-tasks': 'Make a task from a line',
    'library:live-list': 'live lists',
    'library:mark-up': 'Mark up',
    'calendar:fill-my-day': 'Fill my day',
    'calendar:move-to-free': 'Move to the next free time',
    'data:export-password': 'password-protected export',
    'home:projects-board': 'the board of projects',
    'home:status-chips': "Home's status chips",
    'sidebar:areas': 'areas',
    'settings-group:snip': 'Snip to task',
    'settings-group:progress': 'Show my progress',
    'settings-group:calendars': 'subscribed calendars',
    'settings-group:areas': 'areas',
    'settings-group:project-templates': 'project templates',
    'settings-group:task-templates': 'task templates',
    'settings-group:days-off': 'days off',
    'settings-group:focus': 'Focus',
    'project-settings:stage': "a project's stage",
    'project-settings:estimates': 'estimates',
    'project-settings:task-types': 'task types',
    'project-settings:fields': 'custom fields',
    'project-settings:budget': "a project's budget",
    'project-settings:github': 'GitHub',
    'project-settings:rules': 'rules',
    'project-settings:status-reminder': 'status updates',
    'project-settings:triage': 'Triage in Project settings'
  }

  const page = fs
    .readFileSync(path.join(__dirname, '../../docs/user-guide/26-how-much-to-show.md'), 'utf8')
    .replace(/\r\n/g, '\n')
  /** The page's section for one level: its "### <Name>" heading up to the next heading. */
  const section = (name: string): string => {
    const start = page.indexOf(`### ${name}\n`)
    if (start === -1) return ''
    const rest = page.slice(start + 4)
    const end = rest.search(/\n##/)
    return (end === -1 ? rest : rest.slice(0, end)).replace(/\s+/g, ' ')
  }

  it('names every Standard and Everything feature on the user page, under its level', () => {
    const sections: Record<Exclude<InterfaceLevel, 'essentials'>, string> = {
      standard: section('Standard'),
      everything: section('Everything')
    }
    expect(sections.standard).not.toBe('')
    expect(sections.everything).not.toBe('')
    for (const [feature, level] of Object.entries(FEATURE_LEVELS)) {
      if (level === 'essentials') continue
      const words = ON_THE_PAGE[feature]
      expect(words, `${feature} needs its words on the page`).toBeDefined()
      expect(sections[level], `${feature} (${level})`).toContain(words)
    }
  })
})

describe('config migration 40 (interface-level)', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-interface-level-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('starts a new install on Essentials and an existing one on Everything', () => {
    const migration = CONFIG_MIGRATIONS.find((entry) => entry.version === 40)
    expect(migration?.name).toBe('interface-level')

    const fresh: Record<string, unknown> = {}
    migration?.up(fresh, { newInstall: true })
    expect(fresh.ui).toEqual({ interfaceLevel: NEW_INSTALL_LEVEL })
    expect(NEW_INSTALL_LEVEL).toBe('essentials')

    const old: Record<string, unknown> = { ui: { theme: 'dark' } }
    migration?.up(old, { newInstall: false })
    expect(old.ui).toEqual({ theme: 'dark', interfaceLevel: 'everything' })

    const kept: Record<string, unknown> = { ui: { interfaceLevel: 'standard' } }
    migration?.up(kept, { newInstall: false })
    expect(kept.ui).toEqual({ interfaceLevel: 'standard' })
  })

  it('applies through the config store, and keeps a saved level', () => {
    const fresh = new ConfigStore(path.join(dir, 'fresh.json'))
    expect(fresh.get().ui.interfaceLevel).toBe('essentials')

    fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify({ configVersion: 36, ui: {} }))
    const old = new ConfigStore(path.join(dir, 'old.json'))
    expect(old.get().ui.interfaceLevel).toBe('everything')
    expect(old.update({ ui: { interfaceLevel: 'standard' } }).ui.interfaceLevel).toBe('standard')
    // A damaged value is saved as Everything, never as something that hides.
    expect(
      old.update({ ui: { interfaceLevel: 'tiny' as unknown as 'standard' } }).ui.interfaceLevel
    ).toBe('everything')
  })

  it('never touches projects, agents or the automation API', () => {
    fs.writeFileSync(
      path.join(dir, 'busy.json'),
      JSON.stringify({
        configVersion: 36,
        ui: {},
        harness: { enabled: true },
        automationApi: { enabled: true }
      })
    )
    const store = new ConfigStore(path.join(dir, 'busy.json'))
    store.update({ ui: { interfaceLevel: 'essentials' } })
    expect(store.get().harness.enabled).toBe(true)
    expect(store.get().automationApi.enabled).toBe(true)
  })
})
