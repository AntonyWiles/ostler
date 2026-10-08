import { describe, expect, it } from 'vitest'
import {
  homePath,
  legacyRedirect,
  parseAppPath,
  projectPath,
  searchPath,
  settingsPath,
  taskPath
} from '@renderer/navigation/paths'
import { PROJECT_VIEWS, SETTINGS_SECTIONS } from '@renderer/navigation/registry'

describe('path builders', () => {
  it('round-trips every project view', () => {
    for (const view of PROJECT_VIEWS) {
      expect(parseAppPath(projectPath('p 1', view.id))).toEqual({
        kind: 'project',
        projectId: 'p 1',
        view: view.id
      })
    }
    expect(parseAppPath(projectPath('p1'))).toEqual({
      kind: 'project',
      projectId: 'p1',
      view: null
    })
  })

  it('round-trips tasks, home and settings', () => {
    expect(parseAppPath(taskPath('p/1', 't#2'))).toEqual({
      kind: 'task',
      projectId: 'p/1',
      taskId: 't#2'
    })
    expect(parseAppPath(homePath())).toEqual({ kind: 'home' })
    expect(parseAppPath(settingsPath())).toEqual({ kind: 'settings', section: null })
    for (const section of SETTINGS_SECTIONS) {
      expect(parseAppPath(settingsPath(section.id))).toEqual({
        kind: 'settings',
        section: section.id
      })
    }
  })

  it('carries a view’s own parameters and leaves out empty ones', () => {
    expect(projectPath('p1', 'library', { item: 'i 1', new: null })).toBe(
      '/projects/p1/library?item=i+1'
    )
    expect(projectPath('p1', 'files', {})).toBe('/projects/p1/files')
  })

  it('builds and reads the search page (P5.7)', () => {
    expect(searchPath('colour scheme', { type: 'comment' })).toBe(
      '/search?q=colour+scheme&type=comment'
    )
    expect(searchPath()).toBe('/search')
    expect(parseAppPath('/search')).toEqual({ kind: 'search' })
  })

  it('rejects unknown paths', () => {
    expect(parseAppPath('/projects/p1/portfolio')).toBeNull()
    expect(parseAppPath('/settings/nope')).toBeNull()
    expect(parseAppPath('/elsewhere')).toBeNull()
  })
})

describe('old paths', () => {
  it('sends / to Home', () => {
    expect(legacyRedirect('/', '')).toBe('/home')
  })

  it('maps the old Planning parameters', () => {
    expect(legacyRedirect('/', '?project=p1')).toBe('/projects/p1')
    expect(legacyRedirect('/', '?project=p1&view=today')).toBe('/projects/p1/overview')
    expect(legacyRedirect('/', '?project=p1&view=board')).toBe('/projects/p1/board')
    expect(legacyRedirect('/', '?project=p1&view=bin')).toBe('/projects/p1/bin')
    expect(legacyRedirect('/', '?project=p1&view=portfolio')).toBe('/home')
    expect(legacyRedirect('/', '?project=p1&item=w1')).toBe(taskPath('p1', 'w1'))
  })

  it('keeps the Library’s plan hand-off', () => {
    const to = legacyRedirect('/', '?project=p1&agentPlan=g1&sources=a%2Cb')
    expect(to).toBe(projectPath('p1', 'milestones', { agentPlan: 'g1', sources: 'a,b' }))
  })

  it('maps the old project page tabs', () => {
    expect(legacyRedirect('/project/p1', '?tab=library')).toBe('/projects/p1/library')
    expect(legacyRedirect('/project/p1', '?tab=library&item=x&new=note')).toBe(
      projectPath('p1', 'library', { item: 'x', new: 'note' })
    )
    expect(legacyRedirect('/project/p1', '?tab=overview')).toBe('/projects/p1/overview')
    expect(legacyRedirect('/project/p1', '?tab=code&rootLabel=L&rootPath=C%3A%5Cx')).toBe(
      projectPath('p1', 'files', { rootLabel: 'L', rootPath: 'C:\\x' })
    )
    expect(legacyRedirect('/project/p1', '')).toBe('/projects/p1')
  })

  it('maps the old settings tabs', () => {
    expect(legacyRedirect('/settings', '?tab=ai')).toBe('/settings/ai')
    expect(legacyRedirect('/settings', '?tab=nope')).toBe('/settings')
    expect(legacyRedirect('/settings', '?tab=harness')).toBe('/settings/agents')
    expect(legacyRedirect('/settings/database', '')).toBe('/settings/data')
    expect(legacyRedirect('/settings/ai', '')).toBeNull()
  })

  it('leaves current paths alone', () => {
    expect(legacyRedirect('/projects/p1/board', '')).toBeNull()
    expect(legacyRedirect('/home', '')).toBeNull()
  })
})
