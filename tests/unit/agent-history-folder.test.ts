import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import simpleGit from 'simple-git'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'

/** Agent history belongs to the folder it was cloned from (P3.1). */
describe('agent history folder', () => {
  let root: string
  let database: EventDatabase
  let harness: HarnessService
  let project: WatchedProject

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-history-'))
    const folder = path.join(root, 'repo')
    fs.mkdirSync(folder)
    const git = simpleGit(folder)
    await git.init()
    await git.addConfig('user.name', 'Test')
    await git.addConfig('user.email', 'test@example.com')
    fs.writeFileSync(path.join(folder, 'README.md'), '# Repo\n')
    await git.add('.')
    await git.commit('initial')
    database = new EventDatabase(await createMigratedDatabase(root))
    harness = new HarnessService(path.join(root, 'data'), database)
    project = {
      id: 'history',
      name: 'History',
      path: folder,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: 0,
      lastActivity: null,
      harnessToken: 'token'
    }
  })

  afterEach(() => {
    database.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('has none until the control repository exists, then records its source folder', async () => {
    expect(harness.agentHistory(project.id)).toEqual({ exists: false, folder: null })
    await harness.getWorkspaceComparison(project)
    expect(harness.agentHistory(project.id)).toEqual({ exists: true, folder: project.path })
  })

  it('backfills the source folder for history recorded before it was kept', async () => {
    await harness.getWorkspaceComparison(project)
    const metadataPath = path.join(
      harness.getProjectWorkspaceRoot(project.id),
      'control-repository.json'
    )
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'))
    delete metadata.sourcePath
    fs.writeFileSync(metadataPath, JSON.stringify(metadata))
    expect(harness.agentHistory(project.id).folder).toBeNull()

    harness.rememberAgentHistoryFolder(project)
    expect(harness.agentHistory(project.id).folder).toBe(project.path)
  })
})
