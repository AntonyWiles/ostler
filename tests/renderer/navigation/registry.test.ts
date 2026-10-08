import { describe, expect, it } from 'vitest'
import {
  allProjectViews,
  availableProjectView,
  globalViews,
  PROJECT_VIEWS,
  projectViews,
  resolveSettingsSection,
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
      ['home', 'inbox', 'settings']
    ],
    [
      { hasFolder: false, agents: false, ai: true },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'settings']
    ],
    [
      { hasFolder: false, agents: true, ai: false },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'agents', 'settings']
    ],
    [
      { hasFolder: false, agents: true, ai: true },
      ['overview', 'board', 'list', 'calendar', 'timeline', 'milestones', 'library', 'decisions'],
      ['home', 'inbox', 'agents', 'settings']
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
        'files'
      ],
      ['home', 'inbox', 'settings']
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
        'files'
      ],
      ['home', 'inbox', 'settings']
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
        'agents'
      ],
      ['home', 'inbox', 'agents', 'settings']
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
        'agents'
      ],
      ['home', 'inbox', 'agents', 'settings']
    ]
  ]

  it.each(cases)('offers the right views for %o', (ctx, tabs, global) => {
    expect(ids(projectViews(ctx, 'tab'))).toEqual(tabs)
    // Archive and the recycle bin are always reached from the More menu.
    expect(ids(projectViews(ctx, 'more'))).toEqual(['archive', 'bin'])
    expect(ids(allProjectViews(ctx))).toEqual([...tabs, 'archive', 'bin'])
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
      'data',
      'advanced',
      'about'
    ])
  })

  it('maps the settings tabs from before P3.3 to their sections', () => {
    expect(resolveSettingsSection('harness')).toBe('agents')
    expect(resolveSettingsSection('database')).toBe('data')
    expect(resolveSettingsSection('watcher')).toBe('advanced')
    expect(resolveSettingsSection('git')).toBe('advanced')
    expect(resolveSettingsSection('appearance')).toBe('general')
    expect(resolveSettingsSection('ai')).toBe('ai')
    expect(resolveSettingsSection('nope')).toBeNull()
  })

  it('gives every project view a lazy element', () => {
    for (const view of PROJECT_VIEWS) expect(view.element).toBeDefined()
  })
})
