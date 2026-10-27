import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConfigStore } from '../../electron/config-store'
import { groupProjectsByArea } from '../../src/shared/project-areas'
import {
  checkParentProject,
  childrenOf,
  nestProjects,
  parentOf,
  possibleParents
} from '../../src/shared/project-nesting'

const p = (id: string, parentProjectId: string | null = null, areaId: string | null = null) => ({
  id,
  parentProjectId,
  areaId
})

describe('nested projects (MOP-32)', () => {
  it('puts each sub-project right after its parent, keeping their order', () => {
    const projects = [p('kid2', 'house'), p('house'), p('garden'), p('kid1', 'house')]
    expect(nestProjects(projects).map(({ project, depth }) => [project.id, depth])).toEqual([
      ['house', 0],
      ['kid2', 1],
      ['kid1', 1],
      ['garden', 0]
    ])
  })

  it('reads a missing parent, itself, or a deeper chain as the top level', () => {
    const projects = [p('a', 'gone'), p('b', 'b'), p('c'), p('d', 'c'), p('e', 'd')]
    expect(parentOf(projects[0], projects)).toBeNull()
    expect(parentOf(projects[1], projects)).toBeNull()
    expect(parentOf(projects[3], projects)?.id).toBe('c')
    expect(parentOf(projects[4], projects)).toBeNull()
    expect(childrenOf(projects[2], projects).map((project) => project.id)).toEqual(['d'])
  })

  it('allows one level only', () => {
    const projects = [p('house'), p('kitchen', 'house'), p('garden')]
    expect(checkParentProject(projects, 'garden', 'house')).toBe('house')
    expect(checkParentProject(projects, 'garden', null)).toBeNull()
    expect(checkParentProject(projects, 'garden', '')).toBeNull()
    expect(() => checkParentProject(projects, 'garden', 'garden')).toThrow(/itself/)
    expect(() => checkParentProject(projects, 'garden', 'kitchen')).toThrow(/one level/)
    expect(() => checkParentProject(projects, 'house', 'garden')).toThrow(/holds others/)
    expect(() => checkParentProject(projects, 'garden', 'nope')).toThrow(/not found/)
    expect(possibleParents(projects, 'garden').map((project) => project.id)).toEqual(['house'])
    expect(possibleParents(projects, 'house')).toEqual([])
  })

  it('groups a sub-project in its parent’s area, under it', () => {
    const areas = [
      { id: 'home', name: 'Home' },
      { id: 'work', name: 'Work' }
    ]
    const projects = [
      p('desk', 'house', 'work'),
      p('house', null, 'home'),
      p('report', null, 'work')
    ]
    expect(
      groupProjectsByArea(projects, areas).map((group) => [
        group.area?.id ?? null,
        group.projects.map((project) => project.id)
      ])
    ).toEqual([
      ['home', ['house', 'desk']],
      ['work', ['report']],
      [null, []]
    ])
  })
})

describe('config-store nesting', () => {
  let tempDir: string
  let store: ConfigStore

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-nesting-'))
    store = new ConfigStore(path.join(tempDir, 'config.json'))
    store.registerProject({ name: 'House', folder: null, id: 'house' })
    store.registerProject({ name: 'Kitchen', folder: null, id: 'kitchen' })
  })

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('starts every project at the top level and saves a parent', () => {
    expect(store.getProjects().map((project) => project.parentProjectId)).toEqual([null, null])
    expect(store.updateProject('kitchen', { parentProjectId: 'house' }).parentProjectId).toBe(
      'house'
    )
    const reloaded = new ConfigStore(path.join(tempDir, 'config.json'))
    expect(
      reloaded.getProjects().find((project) => project.id === 'kitchen')!.parentProjectId
    ).toBe('house')
    expect(() => store.updateProject('house', { parentProjectId: 'kitchen' })).toThrow()
  })

  it('moves the sub-projects of a removed project to the top level', () => {
    store.updateProject('kitchen', { parentProjectId: 'house' })
    store.removeProject('house')
    expect(store.getProjects().map((project) => [project.id, project.parentProjectId])).toEqual([
      ['kitchen', null]
    ])
  })
})
