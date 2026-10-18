import { describe, expect, it } from 'vitest'
import {
  allProjectViews,
  availableProjectView,
  globalViews,
  hiddenProjectViews,
  openableProjectViews,
  PROJECT_VIEWS,
  projectViewToOpen,
  projectViews,
  SETTINGS_SECTIONS,
  settingsSections,
  type ViewContext
} from '@renderer/navigation/registry'

const ids = (views: { id: string }[]) => views.map((view) => view.id)

describe('navigation registry', () => {
  // Every combination of the three switches a view may depend on.
  const cases: Array<[ViewContext, string[], string[]]> = [
    [
      { hasFolder: false, agents: false, ai: false },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'my-work', 'settings']
    ],
    [
      { hasFolder: false, agents: false, ai: true },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'my-work', 'settings']
    ],
    [
      { hasFolder: false, agents: true, ai: false },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'my-work', 'agents', 'settings']
    ],
    [
      { hasFolder: false, agents: true, ai: true },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'my-work', 'agents', 'settings']
    ],
    [
      { hasFolder: true, agents: false, ai: false },
      [
        'overview',
        'board',
        'list',
        'calendar',
        'timeline',
        'milestones',
        'library',
        'decisions',
        'files',
        'history'
      ],
      ['home', 'inbox', 'my-work', 'settings']
    ],
    [
      { hasFolder: true, agents: false, ai: true },
      [
        'overview',
        'board',
        'list',
        'calendar',
        'timeline',
        'milestones',
        'library',
        'decisions',
        'files',
        'history'
      ],
      ['home', 'inbox', 'my-work', 'settings']
    ],
    [
      { hasFolder: true, agents: true, ai: false },
      [
        'overview',
        'board',
        'list',
        'calendar',
        'timeline',
        'milestones',
        'library',
        'decisions',
        'files',
        'history',
        'agents'
      ],
      ['home', 'inbox', 'my-work', 'agents', 'settings']
    ],
    [
      { hasFolder: true, agents: true, ai: true },
      [
        'overview',
        'board',
        'list',
        'calendar',
        'timeline',
        'milestones',
        'library',
        'decisions',
        'files',
        'history',
        'agents'
      ],
      ['home', 'inbox', 'my-work', 'agents', 'settings']
    ]
  ]

  it.each(cases)('offers the right views for %o', (ctx, tabs, global) => {
    expect(ids(projectViews(ctx, 'tab'))).toEqual(tabs)
    // Archive and the recycle bin are always reached from the More menu.
    expect(ids(projectViews(ctx, 'more'))).toEqual([
      'matrix',
      'triage',
      'someday',
      'costs',
      'shopping',
      'time-report',
      'archive',
      'bin'
    ])
    expect(ids(allProjectViews(ctx))).toEqual([
      ...tabs,
      'matrix',
      'triage',
      'someday',
      'costs',
      'shopping',
      'time-report',
      'archive',
      'bin'
    ])
    // Inbox is registered but hidden until P5.6 builds it.
    expect(ids(globalViews(ctx))).toEqual(global)
  })

  it('falls back to Overview for a view that is unavailable or unknown', () => {
    const noFolder = { hasFolder: false, agents: true, ai: true }
    expect(availableProjectView('board', noFolder)).toBe('board')
    expect(availableProjectView('files', noFolder)).toBe('overview')
    expect(availableProjectView('agents', { hasFolder: true, agents: false, ai: true })).toBe(
      'overview'
    )
    expect(availableProjectView('portfolio', noFolder)).toBe('overview')
    expect(availableProjectView(null, noFolder)).toBe('overview')
  })

  it('offers To triage only when it can hold something, and still opens it from its path', () => {
    const empty: ViewContext = { hasFolder: false, agents: false, ai: false, triage: false }
    for (const ctx of [empty, { ...empty, level: 'essentials' as const }]) {
      expect(ids(projectViews(ctx, 'more'))).not.toContain('triage')
      expect(ids(allProjectViews(ctx))).not.toContain('triage')
      // Not listed as hidden by the level either: there is nothing in it.
      expect(ids(hiddenProjectViews(ctx))).not.toContain('triage')
      expect(ids(openableProjectViews(ctx))).toContain('triage')
      expect(projectViewToOpen('triage', null, ctx)).toBe('triage')
    }
    // The view used last is not reopened once it is no longer offered.
    expect(projectViewToOpen(null, 'triage', empty)).toBe('overview')

    const holding = { ...empty, triage: true }
    expect(ids(projectViews(holding, 'more'))).toContain('triage')
    expect(projectViewToOpen(null, 'triage', holding)).toBe('triage')
  })

  it('has unique, stable ids', () => {
    const projectIds = PROJECT_VIEWS.map((view) => view.id)
    expect(new Set(projectIds).size).toBe(projectIds.length)
    const sectionIds = SETTINGS_SECTIONS.map((section) => section.id)
    expect(new Set(sectionIds).size).toBe(sectionIds.length)
  })

  it('lists the settings sections in the IA order', () => {
    const ctx = { hasFolder: false, agents: false, ai: false }
    expect(settingsSections(ctx).map((section) => section.id)).toEqual([
      'general',
      'projects',
      'people',
      'notifications',
      'ai',
      'agents',
      'connections',
      'data',
      'advanced',
      'about'
    ])
  })

  it('gives every project view a lazy element', () => {
    for (const view of PROJECT_VIEWS) expect(view.element).toBeDefined()
  })
})
