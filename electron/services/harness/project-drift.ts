import simpleGit from 'simple-git'
import { requireProjectFolder } from '@shared/project-folder'
import type { ProjectDriftNode, ProjectDriftOverview, WatchedProject } from '@shared/nexus-api'
import type { HarnessContext } from './context'
import {
  ensureControlRepository,
  getWorkspaceComparison,
  removeWorktreeAndBranch
} from './git-worktree'
import * as fs from 'fs'
import * as path from 'path'

// Kept deliberately simple and adjustable in one place rather than exposed as
// settings - "how much reconciliation work is this" is a rough signal, not a
// precise measurement.
const BEHIND_WARNING = 10
const BEHIND_CRITICAL = 40
const CHANGED_FILES_WARNING = 15
const CHANGED_FILES_CRITICAL = 50

type Relationship = 'equal' | 'ahead' | 'behind' | 'diverged' | 'unavailable'

function classifySeverity(
  relationship: Relationship,
  behind: number,
  changedFiles: number | null,
  workingTree: ProjectDriftNode['workingTree']
): ProjectDriftNode['severity'] {
  if (workingTree && workingTree.conflicted > 0) return 'critical'
  if (relationship === 'diverged') return 'critical'
  if (behind > BEHIND_CRITICAL) return 'critical'
  if (changedFiles !== null && changedFiles > CHANGED_FILES_CRITICAL) return 'critical'
  if (behind > BEHIND_WARNING) return 'warning'
  if (changedFiles !== null && changedFiles > CHANGED_FILES_WARNING) return 'warning'
  return 'ok'
}

async function workingTreeStatusFor(
  worktreePath: string
): Promise<ProjectDriftNode['workingTree']> {
  try {
    const status = await simpleGit(worktreePath).status()
    return {
      modified: status.modified.length,
      untracked: status.not_added.length,
      staged: status.staged.length,
      conflicted: status.conflicted.length
    }
  } catch {
    return null
  }
}

/**
 * Read-only snapshot of how far every worktree Nexus manages for a project -
 * the private control workspace, the human's own checkout, and every active
 * or review-pending agent session - has drifted from the project's default
 * branch. Reuses `getWorkspaceComparison`'s single origin fetch for every
 * node instead of re-fetching per session.
 */
export async function getProjectDriftOverview(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<ProjectDriftOverview> {
  const nodes: ProjectDriftNode[] = []
  const workspaceComparison = await getWorkspaceComparison(ctx, project)
  const metadata = ctx.loadRepositoryMetadata(project.id)
  const defaultBranch = metadata?.sourceBranch ?? workspaceComparison.originBranch ?? null

  if (workspaceComparison.controlPath) {
    const workingTree = await workingTreeStatusFor(workspaceComparison.controlPath)
    nodes.push({
      id: 'control',
      kind: 'control',
      label: 'Control workspace',
      branch: workspaceComparison.controlBranch,
      ahead: workspaceComparison.ahead,
      behind: workspaceComparison.behind,
      changedFiles: workspaceComparison.available ? workspaceComparison.changedFiles : null,
      relationship: workspaceComparison.relationship,
      workingTree,
      severity: classifySeverity(
        workspaceComparison.relationship,
        workspaceComparison.behind,
        workspaceComparison.available ? workspaceComparison.changedFiles : null,
        workingTree
      )
    })
  }

  if (workspaceComparison.humanBranch) {
    let humanAhead = 0
    let humanBehind = 0
    let humanRelationship: Relationship = 'unavailable'
    if (workspaceComparison.controlPath) {
      try {
        const controlGit = simpleGit(workspaceComparison.controlPath)
        const humanRef = `refs/remotes/nexus-human/${workspaceComparison.humanBranch}`
        const counts = await controlGit.raw([
          'rev-list',
          '--left-right',
          '--count',
          `nexus/control...${humanRef}`
        ])
        const [controlAheadText, humanAheadText] = counts.trim().split(/\s+/)
        humanBehind = Number(controlAheadText) || 0
        humanAhead = Number(humanAheadText) || 0
        humanRelationship =
          humanAhead === 0 && humanBehind === 0
            ? 'equal'
            : humanAhead > 0 && humanBehind > 0
              ? 'diverged'
              : humanAhead > 0
                ? 'ahead'
                : 'behind'
      } catch {
        humanRelationship = 'unavailable'
      }
    }
    const workingTree = await workingTreeStatusFor(
      requireProjectFolder(project, 'Comparing with your checkout')
    )
    nodes.push({
      id: 'human',
      kind: 'human',
      label: 'Human checkout',
      branch: workspaceComparison.humanBranch,
      ahead: humanAhead,
      behind: humanBehind,
      changedFiles: null,
      relationship: humanRelationship,
      workingTree,
      severity: classifySeverity(humanRelationship, humanBehind, null, workingTree)
    })
  }

  const defaultRef = workspaceComparison.originBranch
    ? `refs/remotes/nexus-origin/${workspaceComparison.originBranch}`
    : 'nexus/control'

  const state = ctx.getState(project)
  const sessionNodes = [
    ...state.activeSessions.map((session) => ({ session, kind: 'session' as const })),
    ...state.reviewSessions.map((session) => ({ session, kind: 'review' as const }))
  ]

  for (const { session, kind } of sessionNodes) {
    if (!session.workspace || !workspaceComparison.controlPath) continue
    const { branchName } = session.workspace
    const git = simpleGit(workspaceComparison.controlPath)
    let ahead = 0
    let behind = 0
    let changedFiles: number | null = null
    let relationship: Relationship = 'unavailable'
    try {
      const counts = await git.raw([
        'rev-list',
        '--left-right',
        '--count',
        `${defaultRef}...${branchName}`
      ])
      const [behindText, aheadText] = counts.trim().split(/\s+/)
      behind = Number(behindText) || 0
      ahead = Number(aheadText) || 0
      relationship =
        ahead === 0 && behind === 0
          ? 'equal'
          : ahead > 0 && behind > 0
            ? 'diverged'
            : ahead > 0
              ? 'ahead'
              : 'behind'
      changedFiles = Number(
        (await git.raw(['diff', '--name-only', defaultRef, branchName]))
          .split(/\r?\n/)
          .filter(Boolean).length
      )
    } catch {
      relationship = 'unavailable'
    }
    const workingTree = await workingTreeStatusFor(session.workspace.worktreePath)
    nodes.push({
      id: session.id,
      kind,
      label: session.title,
      branch: branchName,
      ahead,
      behind,
      changedFiles,
      relationship,
      workingTree,
      severity: classifySeverity(relationship, behind, changedFiles, workingTree)
    })
  }

  return {
    projectId: project.id,
    defaultBranch,
    generatedAt: Date.now(),
    nodes
  }
}

/**
 * On-demand, read-only conflict preview for one session: attempts a
 * no-commit merge of the session's branch into the default branch inside an
 * ephemeral scratch worktree, reads which files conflicted, then always tears
 * the scratch worktree and branch down again. Deliberately separate from
 * `prepareMergeReview` (which persists its scratch worktree for the actual
 * human merge-review flow) - this call must leave nothing behind.
 */
export async function checkSessionDriftConflicts(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<{ conflictFiles: string[] }> {
  const state = ctx.getState(project)
  const session = [...state.activeSessions, ...state.reviewSessions].find((s) => s.id === sessionId)
  if (!session?.workspace) {
    throw new Error('This session has no Git workspace to check for conflicts')
  }
  const { branchName, baseBranch } = session.workspace

  const controlPath = await ensureControlRepository(ctx, project)
  const checkPath = ctx.driftCheckDir(project.id, sessionId)
  const checkBranch = `nexus/drift-check/${sessionId}`
  const git = simpleGit(controlPath)

  if (fs.existsSync(checkPath)) {
    await removeWorktreeAndBranch(git, checkPath, checkBranch)
  }

  fs.mkdirSync(path.dirname(checkPath), { recursive: true })
  await git.raw(['worktree', 'add', checkPath, '-b', checkBranch, baseBranch])
  const checkGit = simpleGit(checkPath)
  try {
    try {
      await checkGit.merge(['--no-commit', '--no-ff', branchName])
    } catch {
      // Expected for a conflict - the point of this check.
    }
    const conflictFiles = (await checkGit.raw(['diff', '--name-only', '--diff-filter=U']))
      .split(/\r?\n/)
      .map((file) => file.trim())
      .filter(Boolean)
    return { conflictFiles }
  } finally {
    try {
      await checkGit.raw(['merge', '--abort'])
    } catch {
      // Nothing to abort if the merge already failed cleanly or succeeded.
    }
    try {
      await removeWorktreeAndBranch(git, checkPath, checkBranch)
    } catch (error) {
      // Best-effort: a stray drift-check worktree left behind here is scratch
      // space, not user work, and must never mask a successful conflict read.
      console.warn(
        `[HarnessService] Failed to remove drift-check worktree (${checkPath}): ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}
