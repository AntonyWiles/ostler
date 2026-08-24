import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EventDatabase } from '../../electron/services/event-database'
import { ProjectKnowledgeService } from '../../electron/services/project-knowledge-service'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true })
})

describe('ProjectKnowledgeService', () => {
  it('indexes supported documents but excludes code, JSON, YAML, logs, dependencies, and symlinks', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-knowledge-'))
    temporaryDirectories.push(root)
    fs.writeFileSync(path.join(root, 'vision.md'), '# Product vision\nUseful facts')
    fs.writeFileSync(path.join(root, 'app.js'), 'secret code')
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"not-a-document"}')
    fs.writeFileSync(path.join(root, 'settings.yaml'), 'enabled: true')
    fs.writeFileSync(path.join(root, 'settings.yml'), 'enabled: true')
    fs.writeFileSync(path.join(root, 'application.log'), 'not a document')
    fs.mkdirSync(path.join(root, 'archive'))
    fs.writeFileSync(path.join(root, 'archive', 'nested.txt'), 'not scanned recursively')
    fs.mkdirSync(path.join(root, 'node_modules'))
    fs.writeFileSync(path.join(root, 'node_modules', 'readme.md'), 'dependency docs')
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addProjectKnowledgeFolder('project-one', root)
    const service = new ProjectKnowledgeService(database)

    const result = await service.scan({
      id: 'project-one',
      name: 'One',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    })

    expect(result.indexed).toBe(1)
    expect(database.getProjectKnowledge('project-one').map((item) => item.relativePath)).toEqual([
      'vision.md'
    ])
    database.close()
  })

  it('preserves review feedback when rescanning a document', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-knowledge-'))
    temporaryDirectories.push(root)
    fs.writeFileSync(path.join(root, 'idea.txt'), 'An idea')
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addProjectKnowledgeFolder('project-two', root)
    const service = new ProjectKnowledgeService(database)
    const project = {
      id: 'project-two',
      name: 'Two',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    }
    await service.scan(project)
    const item = database.getProjectKnowledge(project.id)[0]
    database.updateProjectKnowledge(project.id, item.id, {
      status: 'accepted',
      feedback: 'Keep it'
    })
    await service.scan(project)
    expect(database.getProjectKnowledge(project.id)[0]).toMatchObject({
      status: 'accepted',
      feedback: 'Keep it'
    })
    database.close()
  })

  it('clears document tracking without touching project files', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-knowledge-'))
    temporaryDirectories.push(root)
    fs.writeFileSync(path.join(root, 'idea.txt'), 'An idea')
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addProjectKnowledgeFolder('project-three', root)
    const service = new ProjectKnowledgeService(database)
    const project = {
      id: 'project-three',
      name: 'Three',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    }
    await service.scan(project)
    database.ignoreProjectKnowledgeFile(project.id, database.getProjectKnowledge(project.id)[0].id)

    database.clearProjectKnowledge(project.id)

    expect(database.getProjectKnowledge(project.id)).toEqual([])
    expect(database.getProjectKnowledgeIgnores(project.id)).toEqual([])
    expect(database.getProjectKnowledgeFolders(project.id)).toEqual([])
    expect(fs.readFileSync(path.join(root, 'idea.txt'), 'utf8')).toBe('An idea')
    database.close()
  })
})
