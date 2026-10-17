import { describe, expect, it } from 'vitest'
import {
  GLOBAL_VIEWS,
  PROJECT_VIEWS,
  SETTINGS_SECTIONS,
  allProjectViews,
  availableProjectView,
  globalViews,
  hiddenGlobalViews,
  hiddenProjectViews,
  hiddenSettingsSections,
  levelKey,
  projectViewToOpen,
  projectViews,
  settingsSections,
  type ViewContext
} from '@renderer/navigation/registry'
import { FEATURE_LEVELS } from '@shared/interface-level'

const ids = (views: readonly { id: string }[]) => views.map((view) => view.id)
const base = { hasFolder: true, agents: false, ai: false }

describe('the registry at each interface level', () => {
  it('lists every view and settings section in the level table', () => {
    const keys = Object.keys(FEATURE_LEVELS)
    for (const entry of [...GLOBAL_VIEWS, ...PROJECT_VIEWS, ...SETTINGS_SECTIONS])
      expect(keys, levelKey(entry)).toContain(levelKey(entry))
  })

  it('offers the four everyday views at Essentials', () => {
    const ctx: ViewContext = { ...base, level: 'essentials' }
    expect(ids(projectViews(ctx, 'tab'))).toEqual([
      'overview',
      'board',
      'list',
      'calendar',
      'library'
    ])
    expect(ids(projectViews(ctx, 'more'))).toEqual(['archive', 'bin'])
    expect(ids(globalViews(ctx))).toEqual(['home', 'inbox', 'settings'])
    expect(ids(settingsSections(ctx))).toEqual([
      'general',
      'projects',
      'people',
      'notifications',
      'data',
      'about'
    ])
  })

  it('adds the planning views at Standard', () => {
    const ctx: ViewContext = { ...base, level: 'standard' }
    expect(ids(projectViews(ctx, 'tab'))).toEqual([
      'overview',
      'board',
      'list',
      'calendar',
      'timeline',
      'milestones',
      'library',
      'decisions',
      'files'
    ])
    expect(ids(projectViews(ctx, 'more'))).toEqual([
      'matrix',
      'someday',
      'time-report',
      'archive',
      'bin'
    ])
    expect(ids(globalViews(ctx))).toEqual(['home', 'inbox', 'my-work', 'settings'])
    expect(ids(settingsSections(ctx))).toContain('ai')
    expect(ids(settingsSections(ctx))).not.toContain('advanced')
  })

  it('offers what it always did at Everything, and with no level at all', () => {
    for (const level of ['everything', undefined] as const) {
      const ctx: ViewContext = { ...base, level }
      expect(ids(allProjectViews(ctx))).toEqual(ids(allProjectViews(base)))
      expect(hiddenProjectViews(ctx)).toEqual([])
      expect(hiddenGlobalViews(ctx)).toEqual([])
      expect(hiddenSettingsSections(ctx)).toEqual([])
      expect(ids(settingsSections(ctx))).toEqual(ids(SETTINGS_SECTIONS))
    }
  })

  it('lists what the level hides, so search can still reach it', () => {
    const ctx: ViewContext = { ...base, level: 'essentials' }
    expect(ids(hiddenProjectViews(ctx))).toEqual([
      'timeline',
      'milestones',
      'decisions',
      'files',
      'history',
      'matrix',
      'triage',
      'someday',
      'costs',
      'shopping',
      'time-report'
    ])
    expect(ids(hiddenGlobalViews(ctx))).toContain('workload')
    expect(ids(hiddenSettingsSections(ctx))).toEqual(['ai', 'agents', 'connections', 'advanced'])
  })

  it('keeps a turned-on feature and its off switch at every level', () => {
    const on: ViewContext = {
      ...base,
      agents: true,
      ai: true,
      automation: true,
      level: 'essentials'
    }
    expect(ids(settingsSections(on))).toEqual([
      'general',
      'projects',
      'people',
      'notifications',
      'ai',
      'agents',
      'connections',
      'data',
      'about'
    ])
    expect(ids(projectViews(on, 'tab'))).toContain('agents')
    expect(ids(globalViews(on))).toContain('agents')
  })

  it('opens a hidden view asked for by path, but not one remembered from before', () => {
    const ctx: ViewContext = { ...base, level: 'essentials' }
    expect(availableProjectView('timeline', ctx)).toBe('timeline')
    expect(projectViewToOpen('timeline', null, ctx)).toBe('timeline')
    expect(projectViewToOpen(null, 'timeline', ctx)).toBe('overview')
    expect(projectViewToOpen(null, 'board', ctx)).toBe('board')
    expect(projectViewToOpen(null, 'timeline', { ...ctx, level: 'standard' })).toBe('timeline')
    // Availability still wins: no folder, no Files, at any level.
    expect(projectViewToOpen('files', null, { ...ctx, hasFolder: false })).toBe('overview')
  })
})
