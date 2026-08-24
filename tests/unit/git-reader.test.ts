import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { GitReaderService } from '../../electron/services/git-reader'
import type { WatchedProject } from '../../src/shared/nexus-api'

describe('git-reader.ts', () => {
  let tempDir: string
  let project: WatchedProject
  let service: GitReaderService

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-git-reader-'))
    project = {
      id: 'project-1',
      name: 'Test project',
      path: path.join(tempDir, 'missing-project'),
      color: '#fff',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null
    }
    service = new GitReaderService()
  })

  afterEach(() => {
    service.stopAll()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('returns a safe empty state for missing or non-Git projects', async () => {
    const state = await service.getState(project.id, project.path, 10)

    expect(state).toEqual({
      projectId: project.id,
      isGitRepo: false,
      currentBranch: null,
      lastCommit: null,
      workingTreeStatus: { modified: 0, untracked: 0, staged: 0, conflicted: 0 },
      recentCommits: [],
      remoteUrl: null
    })
  })

  it('does not create a polling loop for a non-Git project', async () => {
    const commits: unknown[] = []

    await service.startMonitoring(project, 10, (projectId, newCommits) => {
      commits.push({ projectId, newCommits })
    })

    expect(await service.getLog(project.id, 10)).toEqual([])
    expect(commits).toEqual([])
  })

  it('keeps read failures isolated from the caller', async () => {
    const state = await service.getState('unknown-project', path.join(tempDir, 'nowhere'), 10)

    expect(state.isGitRepo).toBe(false)
    expect(await service.getLog('unknown-project', 10)).toEqual([])
  })

  it('reads both the commit subject and body without writing to the repository', async () => {
    const repoPath = path.join(tempDir, 'repository')
    fs.mkdirSync(repoPath)
    const git = simpleGit(repoPath)
    await git.init()
    await git.addConfig('user.name', 'Nexus Test')
    await git.addConfig('user.email', 'nexus@example.test')
    fs.writeFileSync(path.join(repoPath, 'README.md'), '# Test\n')
    await git.add('README.md')
    await git.commit(
      'feat: preserve commit context\n\nThis explains the project-management intent.'
    )

    project.path = repoPath
    await service.startMonitoring(project, 60_000, () => undefined)

    const [commit] = await service.getLog(project.id, 1)
    expect(commit.message).toBe('feat: preserve commit context')
    expect(commit.body).toBe('This explains the project-management intent.')
  })
})
