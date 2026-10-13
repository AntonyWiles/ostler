import * as fs from 'fs'
import * as path from 'path'
import simpleGit from 'simple-git'
import type {
  HarnessControlExport,
  HarnessControlExportMerge,
  HarnessMergeReviewWorkspace,
  HumanControlConflict,
  HumanControlReconciliation,
  HarnessSession,
  HarnessSessionBranchComparison,
  HarnessSessionDiff,
  HarnessTaskRejection,
  HarnessWorkspace,
  NexusWorkspaceComparison,
  WatchedProject
} from '@shared/nexus-api'
import { projectFolder, requireProjectFolder } from '@shared/project-folder'
import { isWithinRoot, pathsEqual } from '../../paths'
import { labelPathLowIntegrity } from '../sandbox-service'
import { writeCommitHook } from '../harness-commit-hook'
import type { HarnessContext } from './context'
import { stopWorkspaceSetup } from './context'
import {
  emptyState,
  isNexusSessionBranch,
  parseWorktreeListing,
  requireSession,
  toSession,
  type HumanCheckoutFreshness,
  type StoredSession
} from './types'
import { settleSessionTasks } from './sessions'
import { stopWorkspaceProcesses } from './workspace-processes'
import { t } from '@shared/i18n'
import type { AgentRunChoice } from '@shared/agent-model'
import { Refusal } from '@shared/refusal'
import { BRAND } from '@shared/brand'
import { withErrorDetails } from '@shared/error-details'
import {
  MergeConflictRefusal,
  parseUnmergedStatus,
  type MergeConflictFile
} from '@shared/merge-conflict'

/** "Nexus copy of your project", in the interface language. */
const nexusCopy = () => t('errors:gitWorktree.nexusCopy')

interface StoredHumanReconciliation {
  projectId: string
  worktreePath: string
  branchName: string
  originalControlCommit: string
  humanCommit: string
  humanBranch: string
  createdAt: string
  /** The files that actually conflicted when the isolated merge began. */
  conflictFiles?: string[]
}

/** Nexus-owned runtime directories are never agent deliverables. */
const NEXUS_SCRATCH_PATHS = ['.opencode', '.nexus-opencode-home']

function excludeNexusScratchPaths(worktreePath: string): void {
  const gitFile = path.join(worktreePath, '.git')
  if (!fs.existsSync(gitFile)) return
  const gitDir = fs.statSync(gitFile).isDirectory()
    ? gitFile
    : path.resolve(
        worktreePath,
        fs
          .readFileSync(gitFile, 'utf8')
          .match(/^gitdir:\s*(.+)$/m)?.[1]
          ?.trim() ?? ''
      )
  if (!gitDir) return
  const excludePath = path.join(gitDir, 'info', 'exclude')
  const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : ''
  const missing = NEXUS_SCRATCH_PATHS.filter((entry) => !existing.includes(entry))
  if (missing.length) {
    fs.mkdirSync(path.dirname(excludePath), { recursive: true })
    fs.appendFileSync(excludePath, `\n# Nexus runtime scratch\n${missing.join('\n')}\n`, 'utf8')
  }
}

/**
 * Provisions an isolated Git branch + worktree for a new session, forked from
 * the project's current HEAD. Returns null (not an error) when the project
 * isn't a Git repo — the harness still works for coordination-only use.
 * This is the one deliberate exception to "project Git is read-only": it only
 * ever creates a new `nexus/session/*` branch and a worktree living under the
 * Nexus data directory, never touches the human's own checked-out branch,
 * index, or working tree.
 */
export async function provisionWorkspace(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessWorkspace | null> {
  const sourceGit = simpleGit(requireProjectFolder(project, 'Starting an agent session'))
  let isRepo = false
  try {
    isRepo = await sourceGit.checkIsRepo()
  } catch {
    isRepo = false
  }
  if (!isRepo) return null

  const controlPath = await ensureControlRepository(ctx, project)
  const git = simpleGit(controlPath)
  await assertAgentStartSafe(project, controlPath)
  const baseBranch = 'nexus/control'
  const baseCommit = (await git.revparse(['HEAD'])).trim()

  const slot = ctx.claimWorkspaceSlot(project, sessionId)
  const branchName = `nexus/session/${sessionId}`
  fs.mkdirSync(path.dirname(slot.worktreePath), { recursive: true })
  try {
    await git.raw(['worktree', 'add', slot.worktreePath, '-b', branchName, baseBranch])
  } catch (error) {
    ctx.releaseWorkspaceSlot(project, slot.slotId)
    throw new Error(
      t('errors:gitWorktree.couldNotCreateAgent', {
        message: error instanceof Error ? error.message : String(error)
      })
    )
  }

  try {
    excludeNexusScratchPaths(slot.worktreePath)
    ctx.syncCommitRules(project)
    const hooksPath = ctx.commitHooksDir(project.id, sessionId)
    const validatorPath = ctx.commitValidatorPath(project.id, sessionId)
    writeCommitHook(hooksPath, validatorPath, ctx.commitRulesPath(project.id), process.execPath)
    // Linked worktrees otherwise share the control repository's hook path.
    // Make this setting worktree-specific so Nexus's own integration commits
    // and every other session keep their own policy hook.
    await git.raw(['config', '--local', 'extensions.worktreeConfig', 'true'])
    await simpleGit(slot.worktreePath, {
      unsafe: { allowUnsafeHooksPath: true }
    }).raw(['config', '--worktree', 'core.hooksPath', hooksPath])
  } catch (error) {
    // A policy is an enforcement boundary, not an optional enhancement. Do
    // not hand an agent a workspace when the pre-commit gate could not be
    // installed.
    try {
      await git.raw(['worktree', 'remove', slot.worktreePath, '--force'])
      await git.raw(['branch', '-D', branchName])
    } catch {
      // Preserve the original hook-installation error below.
    }
    ctx.releaseWorkspaceSlot(project, slot.slotId)
    const thrownMessage = (error as { message?: unknown } | null)?.message
    const message = thrownMessage === undefined ? String(error) : String(thrownMessage)
    throw new Error(t('errors:gitWorktree.failedInstallAgentCommit', { message }))
  }

  // Best-effort: a workspace is fully usable without this label, it just
  // means the OS write boundary enforced by SandboxService
  // isn't active for it. A labeling failure shouldn't block session start.
  try {
    await labelPathLowIntegrity(slot.worktreePath)
  } catch (error) {
    console.warn(
      `[HarnessService] Failed to label workspace as Low integrity (${slot.worktreePath}): ${error instanceof Error ? error.message : String(error)}`
    )
  }

  return {
    branchName,
    worktreePath: slot.worktreePath,
    baseBranch,
    baseCommit,
    slotId: slot.slotId
  }
}

/**
 * Creates the Nexus-owned control checkout once. It is a separate Git
 * repository, so `nexus/*` refs and worktree registrations cannot appear in
 * the user's checkout. Its origin is removed immediately: session processes
 * inherit no remote capable of pushing the user's default branch.
 */
export async function ensureControlRepository(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<string> {
  const controlPath = ctx.controlDir(project.id)
  try {
    if (fs.existsSync(controlPath)) {
      // The `.git` check has to come first. `checkIsRepo()` asks whether the
      // path is *inside* a work tree, which walks up to parent directories --
      // so if the Nexus data directory ever sits inside a Git repository, a
      // leftover empty folder here would be accepted as the control
      // repository, and every control operation after it (branch -M, worktree
      // add, merge, reset --hard) would run against that enclosing repository
      // instead of one Nexus owns.
      if (
        fs.existsSync(path.join(controlPath, '.git')) &&
        (await simpleGit(controlPath).checkIsRepo())
      ) {
        return controlPath
      }
      // The directory exists but holds no repository -- an interrupted clone.
      // `git clone` refuses a non-empty destination, so leaving this in place
      // makes every later session start fail with no way out but deleting it
      // by hand. It is wholly inside Nexus data, so removing it is safe.
      fs.rmSync(controlPath, { recursive: true, force: true })
    }
  } catch {
    // A partial clone is never safe to reuse. It is wholly inside Nexus data.
    fs.rmSync(controlPath, { recursive: true, force: true })
  }

  const sourcePath = requireProjectFolder(project, 'Agent work')
  const sourceGit = simpleGit(sourcePath)
  const sourceBranch = (await sourceGit.branch()).current
  if (!sourceBranch) throw new Refusal('Cannot create Nexus workspace from a detached project HEAD')
  let sourceRemoteUrl: string | null = null
  try {
    sourceRemoteUrl = (await sourceGit.raw(['remote', 'get-url', 'origin'])).trim() || null
  } catch {
    // Local-only repositories remain usable; they simply have no comparison remote.
  }

  fs.mkdirSync(path.dirname(controlPath), { recursive: true })
  await simpleGit().clone(sourcePath, controlPath)
  const createdGit = simpleGit(controlPath)
  try {
    await createdGit.remote(['remove', 'origin'])
  } catch {
    // A clone without origin is already in the intended safe state.
  }
  await createdGit.raw(['branch', '-M', 'nexus/control'])
  ctx.saveRepositoryMetadata(project.id, {
    sourceRemoteUrl,
    sourceBranch,
    createdAt: new Date().toISOString(),
    sourcePath
  })
  return controlPath
}

/**
 * Whether the project has agent history (a control repository under the data
 * directory), and the folder that history was made from when it is known.
 */
export function readAgentHistory(
  ctx: HarnessContext,
  projectId: string
): { exists: boolean; folder: string | null } {
  const exists = fs.existsSync(path.join(ctx.controlDir(projectId), '.git'))
  return { exists, folder: ctx.loadRepositoryMetadata(projectId)?.sourcePath ?? null }
}

/**
 * Records the folder a project's agent history came from, for history made
 * before that was recorded. Called while the folder is still linked, just
 * before it is unlinked, so a later re-link can be told apart from a new one.
 */
export function rememberAgentHistoryFolder(ctx: HarnessContext, project: WatchedProject): void {
  const folder = projectFolder(project)
  const metadata = ctx.loadRepositoryMetadata(project.id)
  if (folder === null || metadata === null || metadata.sourcePath) return
  ctx.saveRepositoryMetadata(project.id, { ...metadata, sourcePath: folder })
}

export async function readHumanCheckoutFreshness(
  project: WatchedProject,
  controlPath: string
): Promise<HumanCheckoutFreshness> {
  const humanGit = simpleGit(requireProjectFolder(project, 'Comparing with your checkout'))
  const controlGit = simpleGit(controlPath)
  const branch = (await humanGit.branch()).current
  if (!branch) throw new Refusal(t('errors:gitWorktree.folderNotBranchCheck'))
  const [commit, status] = await Promise.all([humanGit.revparse(['HEAD']), humanGit.status()])
  const humanRef = `refs/remotes/nexus-human/${branch}`
  await controlGit.fetch([
    requireProjectFolder(project, 'Comparing with your checkout'),
    `+refs/heads/${branch}:${humanRef}`
  ])
  const counts = await controlGit.raw([
    'rev-list',
    '--left-right',
    '--count',
    `nexus/control...${humanRef}`
  ])
  const [controlAheadText, humanAheadText] = counts.trim().split(/\s+/)
  const controlAhead = Number(controlAheadText) || 0
  const humanAhead = Number(humanAheadText) || 0
  const relationship =
    controlAhead === 0 && humanAhead === 0
      ? 'equal'
      : controlAhead > 0 && humanAhead > 0
        ? 'diverged'
        : humanAhead > 0
          ? 'human-ahead'
          : 'control-ahead'
  const dirty = !status.isClean()
  const agentStartMessage = dirty
    ? t('errors:gitWorktree.folderHasUncommittedChanges')
    : relationship === 'human-ahead' || relationship === 'diverged'
      ? t('errors:gitWorktree.folderHasCommitsDoes', { nexusCopy: nexusCopy() })
      : null
  return {
    branch,
    commit: commit.trim(),
    dirty,
    relationship,
    controlAhead,
    agentStartAllowed: agentStartMessage === null,
    agentStartMessage
  }
}

/**
 * How many commits of merged agent work the human's checked-out branch is
 * missing, or null when that cannot be told. Read-only toward the human
 * checkout, and never creates the control repository: a project no agent has
 * run in yet simply has nothing to export.
 */
export async function readUnexportedControlCommits(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<number | null> {
  const controlPath = ctx.controlDir(project.id)
  if (!fs.existsSync(path.join(controlPath, '.git'))) return null
  try {
    return (await readHumanCheckoutFreshness(project, controlPath)).controlAhead
  } catch {
    // Detached HEAD, missing branch, unreadable repository: unknown, not zero.
    return null
  }
}

export async function assertAgentStartSafe(
  project: WatchedProject,
  controlPath: string
): Promise<void> {
  const freshness = await readHumanCheckoutFreshness(project, controlPath)
  if (!freshness.agentStartAllowed) throw new Refusal(freshness.agentStartMessage!)
}

/**
 * Human-confirmed only: imports committed work from the watched checkout into
 * Nexus control. The source checkout is read-only throughout this operation.
 */
export async function importHumanCheckoutIntoControl(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<NexusWorkspaceComparison> {
  const controlPath = await ensureControlRepository(ctx, project)
  const freshness = await readHumanCheckoutFreshness(project, controlPath)
  if (freshness.dirty) {
    throw new Refusal(
      'Your folder has uncommitted changes. Commit or stash them first; only committed work can be imported.'
    )
  }
  if (freshness.relationship === 'equal') {
    return getWorkspaceComparison(ctx, project)
  }
  const controlGit = simpleGit(controlPath)
  await ensureCleanControlForHumanOperation(controlGit, controlPath)
  const importRef = `refs/remotes/nexus-human/${freshness.branch}`
  await controlGit.fetch([
    requireProjectFolder(project, 'Bringing your checkout into Nexus'),
    `+refs/heads/${freshness.branch}:${importRef}`
  ])
  if (freshness.relationship === 'control-ahead') {
    await removeRedundantHumanImport(
      ctx,
      project,
      controlGit,
      importRef,
      freshness.branch,
      freshness.commit
    )
    return getWorkspaceComparison(ctx, project)
  }
  const originalControlCommit = (await controlGit.revparse(['nexus/control'])).trim()
  try {
    if (freshness.relationship === 'human-ahead') {
      // A fast-forward keeps control on the exact human commit.  Using
      // --no-ff here used to create a content-identical merge commit, which
      // made the monitor permanently show "1 ahead" after an import.
      await controlGit.merge(['--ff-only', importRef])
    } else {
      // The private repository can inherit merge.ff=only from a system or
      // global configuration.  A human-confirmed divergent import has an
      // explicit policy: create a merge commit when the trees do not conflict.
      // Put the config override on this invocation only; never mutate either
      // repository's configuration.
      await controlGit.raw([
        '-c',
        'merge.ff=false',
        'merge',
        '--no-ff',
        '--no-edit',
        '-m',
        `Import human checkout: ${freshness.branch} (${freshness.commit.slice(0, 8)})`,
        importRef
      ])
    }
  } catch (error) {
    const conflictFiles = await unmergedPaths(controlGit)
    const mergeInProgress = fs.existsSync(path.join(controlPath, '.git', 'MERGE_HEAD'))
    if (mergeInProgress) {
      try {
        await controlGit.raw(['merge', '--abort'])
      } catch {
        // The verification below reports an unsafe partial state precisely.
      }
    }
    const status = await controlGit.status()
    const controlAfter = (await controlGit.revparse(['nexus/control'])).trim()
    if (!status.isClean() || controlAfter !== originalControlCommit) {
      throw new Error(t('errors:gitWorktree.importFailedNeedsRepair', { nexusCopy: nexusCopy() }))
    }
    const reason = boundedGitError(error)
    if (conflictFiles.length > 0) {
      throw new Refusal(
        t('errors:gitWorktree.committedHistoriesConflictFiles', {
          count: conflictFiles.length,
          join: conflictFiles.slice(0, 5).join(', ')
        })
      )
    }
    throw new Error(t('errors:gitWorktree.importCouldNotStart', { reason }))
  }
  const newControlCommit = (await controlGit.revparse(['nexus/control'])).trim()
  const [clean, containsOriginal, containsHuman] = await Promise.all([
    controlGit.status().then((status) => status.isClean()),
    isAncestor(controlGit, originalControlCommit, newControlCommit),
    isAncestor(controlGit, freshness.commit, newControlCommit)
  ])
  if (!clean || !containsOriginal || !containsHuman) {
    throw new Error(t('errors:gitWorktree.importFinishedButFailed'))
  }
  return getWorkspaceComparison(ctx, project)
}

async function unmergedPaths(git: ReturnType<typeof simpleGit>): Promise<string[]> {
  return (await git.raw(['diff', '--name-only', '--diff-filter=U']))
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function boundedGitError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const line = raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find((item) => item && !item.startsWith('hint:') && !item.startsWith('git '))
  return (line || 'Git rejected the import').slice(0, 300)
}

async function ensureCleanControlForHumanOperation(
  git: ReturnType<typeof simpleGit>,
  controlPath: string
): Promise<void> {
  if ((await git.status()).isClean()) return
  const gitPath = (await git.raw(['rev-parse', '--git-path', 'MERGE_HEAD'])).trim()
  const mergeHeadPath = path.isAbsolute(gitPath) ? gitPath : path.resolve(controlPath, gitPath)
  if (!fs.existsSync(mergeHeadPath)) {
    throw new Refusal(
      t('errors:gitWorktree.hasUnrelatedUncommittedChanges', { nexusCopy: nexusCopy() })
    )
  }
  try {
    await git.raw(['merge', '--abort'])
  } catch (error) {
    throw new Error(
      t('errors:gitWorktree.couldNotCleanUp', { boundedGitError: boundedGitError(error) })
    )
  }
  if (!(await git.status()).isClean()) {
    throw new Error(t('errors:gitWorktree.couldNotCheckAfter', { nexusCopy: nexusCopy() }))
  }
}

export async function isAncestor(
  git: ReturnType<typeof simpleGit>,
  ancestor: string,
  descendant: string
): Promise<boolean> {
  try {
    await git.raw(['merge-base', '--is-ancestor', ancestor, descendant])
    return true
  } catch {
    return false
  }
}

/**
 * Removes the old, no-op merge shape created by versions that forced --no-ff
 * during a fast-forward human import.  This is deliberately narrow: it only
 * rewrites the private control branch when its sole extra commit is that
 * synthetic import and it has the same tree as the human commit.
 */
export async function removeRedundantHumanImport(
  ctx: HarnessContext,
  project: WatchedProject,
  git: ReturnType<typeof simpleGit>,
  humanRef: string,
  humanBranch: string,
  humanCommit: string
): Promise<void> {
  const controlCommit = (await git.revparse(['nexus/control'])).trim()
  const state = ctx.loadState(project.id)
  if (state?.sessions.some((session) => session.workspace?.baseCommit === controlCommit)) return

  const [aheadText, behindText] = (
    await git.raw(['rev-list', '--left-right', '--count', `nexus/control...${humanRef}`])
  )
    .trim()
    .split(/\s+/)
  if (Number(aheadText) !== 1 || Number(behindText) !== 0) return

  const [parentsText, subject, controlTree, humanTree] = await Promise.all([
    git.raw(['show', '-s', '--format=%P', 'nexus/control']),
    git.raw(['show', '-s', '--format=%s', 'nexus/control']),
    git.revparse(['nexus/control^{tree}']),
    git.revparse([`${humanRef}^{tree}`])
  ])
  const parents = parentsText.trim().split(/\s+/).filter(Boolean)
  const expectedSubject = `Import human checkout: ${humanBranch} (${humanCommit.slice(0, 8)})`
  const isSyntheticImport =
    parents.length === 2 &&
    parents.includes(humanCommit) &&
    subject.trim() === expectedSubject &&
    controlTree.trim() === humanTree.trim()
  if (!isSyntheticImport) return

  await git.reset(['--hard', humanRef])
}

/**
 * Copies Nexus's merged agent work out of the private control repository and
 * into the human's own checkout, as a new branch and nothing more.
 *
 * This is the only direction Nexus writes to the human's repository, and it
 * writes exactly one ref: `git fetch` with an explicit refspec touches no
 * working tree, moves no HEAD, and pushes nothing. Merging stays the human's
 * decision, so a dirty checkout is not a reason to refuse - their files are
 * never touched. Without this the agent's work could only leave the control
 * repository by hand-typed Git, and removing the project would strand it.
 */
export async function exportControlToCheckout(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<HarnessControlExport> {
  const controlPath = await ensureControlRepository(ctx, project)
  const control = simpleGit(controlPath)
  const humanGit = simpleGit(requireProjectFolder(project, 'Bringing agent work into your folder'))
  if (!(await humanGit.checkIsRepo())) {
    throw new Refusal(t('errors:gitWorktree.projectNotGitRepository'))
  }
  const humanBranch = (await humanGit.branch()).current
  if (!humanBranch) {
    throw new Refusal(t('errors:gitWorktree.folderNotBranchCheck2'))
  }

  const controlCommit = (await control.revparse(['nexus/control'])).trim()
  // Already present in the human checkout: exporting would create a branch
  // that says nothing, so say that instead of making one.
  if (await isAncestor(humanGit, controlCommit, 'HEAD')) {
    throw new Refusal(t('errors:gitWorktree.folderAlreadyHasAll'))
  }

  const stamp = new Date()
    .toISOString()
    .slice(0, 16)
    .replace(/[:T]/g, '-')
    .replace(/-(\d\d)-(\d\d)$/, '-$1$2')
  let branchName = `nexus/export/${stamp}`
  let suffix = 2
  // Two exports in the same minute must not collide, and an existing branch
  // is never overwritten - the refspec below is deliberately not forced.
  while (
    (
      await humanGit
        .raw(['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`])
        .catch(() => '')
    ).trim()
  ) {
    branchName = `nexus/export/${stamp}-${suffix++}`
  }

  await humanGit.fetch([controlPath, `nexus/control:refs/heads/${branchName}`])

  const ahead = Number(
    (await humanGit.raw(['rev-list', '--count', `HEAD..refs/heads/${branchName}`])).trim()
  )
  return {
    branchName,
    commit: controlCommit,
    ahead,
    humanBranch,
    mergeCommand: `git merge --no-ff ${branchName}`,
    diffCommand: `git diff ${humanBranch}...${branchName}`
  }
}

/**
 * Human-confirmed: merges a branch `exportControlToCheckout` created into the
 * branch it was exported against, so agent work reaches the checkout without
 * the human typing Git. This writes to the human's checked-out branch, so it
 * keeps every rule that applies to that (see AGENTS.md): it is only ever a UI
 * action a human confirmed, never automatic or agent-triggered; it refuses a
 * checkout with staged or modified files, or one on a different branch; and a
 * merge that conflicts is aborted, never left with conflict markers.
 */
export async function mergeExportIntoCheckout(
  project: WatchedProject,
  exportBranch: string,
  expectedHumanBranch: string
): Promise<HarnessControlExportMerge> {
  if (!/^nexus\/export\/[\w.-]+$/.test(exportBranch)) {
    throw new Refusal(t('errors:gitWorktree.onlyBranchNexusExported'))
  }
  const humanGit = simpleGit(requireProjectFolder(project, 'Bringing agent work into your folder'))
  const humanBranch = (await humanGit.branch()).current
  if (humanBranch !== expectedHumanBranch) {
    throw new Refusal(
      humanBranch
        ? t('errors:gitWorktree.folderOnOtherBranch', {
            branch: humanBranch,
            expected: expectedHumanBranch,
            exportBranch
          })
        : t('errors:gitWorktree.folderOnNoBranch', { expected: expectedHumanBranch, exportBranch })
    )
  }
  const status = await humanGit.status()
  // Untracked files are left out: Git itself refuses a merge that would
  // overwrite one, so they cannot be lost, and they are rarely unrelated work.
  const changed = status.files.filter((file) => file.index !== '?' || file.working_dir !== '?')
  if (changed.length > 0) {
    throw new Refusal(
      t('errors:gitWorktree.folderHasUncommittedFiles', {
        files: `${changed
          .slice(0, 5)
          .map((file) => file.path)
          .join(', ')}${changed.length > 5 ? ', …' : ''}`
      })
    )
  }
  const before = (await humanGit.revparse(['HEAD'])).trim()
  try {
    await humanGit.merge([
      '--no-ff',
      exportBranch,
      '-m',
      `Merge Nexus agent work (${exportBranch})`
    ])
  } catch (error) {
    try {
      await humanGit.raw(['merge', '--abort'])
    } catch {
      // Nothing to abort: the merge refused before it started.
    }
    throw new Refusal(
      t('errors:gitWorktree.mergingConflictsSoWas', {
        exportBranch,
        humanBranch,
        boundedGitError: boundedGitError(error)
      })
    )
  }
  const commit = (await humanGit.revparse(['HEAD'])).trim()
  return { exportBranch, humanBranch, previousCommit: before, commit }
}

/** Fetches origin only into the private control repository and never pushes. */
export async function getWorkspaceComparison(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<NexusWorkspaceComparison> {
  let controlPath: string
  try {
    controlPath = await ensureControlRepository(ctx, project)
  } catch (error) {
    return unavailableComparison(error, null)
  }
  const metadata = ctx.loadRepositoryMetadata(project.id)
  if (!metadata?.sourceRemoteUrl) {
    // No origin to diff against, but the human-checkout-vs-control freshness
    // check (which drives the agent-start gate and the "Import committed
    // human work" action) is independent of origin and must still run -
    // otherwise the UI can only show the generic "not fresh" message with no
    // way to see why or fix it.
    const human = await readHumanCheckoutFreshness(project, controlPath)
    return {
      ...unavailableComparison(t('errors:gitWorktree.projectHasNoOrigin'), controlPath),
      humanBranch: human.branch,
      humanCommit: human.commit,
      humanWorkingTreeDirty: human.dirty,
      humanRelationship: human.relationship,
      humanControlAhead: human.controlAhead,
      agentStartAllowed: human.agentStartAllowed,
      agentStartMessage: human.agentStartMessage
    }
  }

  const git = simpleGit(controlPath)
  const remoteRef = `refs/remotes/nexus-origin/${metadata.sourceBranch}`
  try {
    const human = await readHumanCheckoutFreshness(project, controlPath)
    await git.fetch([
      '--no-tags',
      metadata.sourceRemoteUrl,
      `+refs/heads/${metadata.sourceBranch}:${remoteRef}`
    ])
    const controlCommit = (await git.revparse(['nexus/control'])).trim()
    const originCommit = (await git.revparse([remoteRef])).trim()
    const [aheadText, behindText] = (
      await git.raw(['rev-list', '--left-right', '--count', `nexus/control...${remoteRef}`])
    )
      .trim()
      .split(/\s+/)
    const ahead = Number(aheadText) || 0
    const behind = Number(behindText) || 0
    const relationship =
      ahead === 0 && behind === 0
        ? 'equal'
        : ahead > 0 && behind > 0
          ? 'diverged'
          : ahead > 0
            ? 'ahead'
            : 'behind'
    const changedFiles = Number(
      (await git.raw(['diff', '--name-only', 'nexus/control', remoteRef]))
        .split(/\r?\n/)
        .filter(Boolean).length
    )
    const history = ctx.loadComparisonHistory(project.id)
    const checkedAt = new Date().toISOString()
    if (relationship === 'equal') history.lastEqualAt = checkedAt
    history.checkedAt = checkedAt
    ctx.saveComparisonHistory(project.id, history)
    return {
      available: true,
      controlPath,
      controlBranch: 'nexus/control',
      controlCommit,
      originBranch: metadata.sourceBranch,
      originCommit,
      relationship,
      ahead,
      behind,
      changedFiles,
      lastEqualAt: history.lastEqualAt,
      checkedAt,
      message: null,
      humanBranch: human.branch,
      humanCommit: human.commit,
      humanWorkingTreeDirty: human.dirty,
      humanRelationship: human.relationship,
      humanControlAhead: human.controlAhead,
      agentStartAllowed: human.agentStartAllowed,
      agentStartMessage: human.agentStartMessage
    }
  } catch (error) {
    return unavailableComparison(error, controlPath)
  }
}

export function unavailableComparison(
  error: unknown,
  controlPath: string | null
): NexusWorkspaceComparison {
  return {
    available: false,
    controlPath,
    controlBranch: null,
    controlCommit: null,
    originBranch: null,
    originCommit: null,
    relationship: 'unavailable',
    ahead: 0,
    behind: 0,
    changedFiles: 0,
    lastEqualAt: null,
    checkedAt: null,
    message: error instanceof Error ? error.message : String(error),
    humanBranch: null,
    humanCommit: null,
    humanWorkingTreeDirty: false,
    humanRelationship: 'unavailable',
    humanControlAhead: 0,
    agentStartAllowed: false,
    agentStartMessage: 'Workspace freshness could not be verified.'
  }
}

/**
 * Read-only: how a finished session's branch compares to the project's real
 * default branch, plus copyable (never executed) command text for a human to
 * review or open a PR themselves - Nexus stays out of push/PR entirely.
 *
 * Reuses `getWorkspaceComparison`'s existing read-only origin fetch (a single
 * `git fetch` into the private control repository's `nexus-origin/<branch>`
 * ref) rather than adding a second fetch path; when the project has no origin
 * remote, this falls back to the locally tracked `nexus/control` snapshot and
 * says so in `message`.
 */
export async function getSessionBranchComparison(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessSessionBranchComparison> {
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) {
    return unavailableSessionBranchComparison(t('errors:gitWorktree.sessionHasNoGit'))
  }
  const { branchName } = session.workspace

  const workspaceComparison = await getWorkspaceComparison(ctx, project)
  if (!workspaceComparison.controlPath) {
    return unavailableSessionBranchComparison(
      workspaceComparison.message ?? t('errors:gitWorktree.comparisonUnavailable')
    )
  }

  const metadata = ctx.loadRepositoryMetadata(project.id)
  const defaultBranch =
    metadata?.sourceBranch ?? workspaceComparison.originBranch ?? session.workspace.baseBranch
  const usedRemoteFetch = workspaceComparison.available && workspaceComparison.originBranch !== null
  const defaultRef = usedRemoteFetch
    ? `refs/remotes/nexus-origin/${workspaceComparison.originBranch}`
    : 'nexus/control'

  const git = simpleGit(workspaceComparison.controlPath)
  try {
    const counts = await git.raw([
      'rev-list',
      '--left-right',
      '--count',
      `${defaultRef}...${branchName}`
    ])
    const [behindText, aheadText] = counts.trim().split(/\s+/)
    const ahead = Number(aheadText) || 0
    const behind = Number(behindText) || 0
    const relationship =
      ahead === 0 && behind === 0
        ? 'equal'
        : ahead > 0 && behind > 0
          ? 'diverged'
          : ahead > 0
            ? 'ahead'
            : 'behind'
    return {
      available: true,
      sessionBranch: branchName,
      defaultBranch,
      relationship,
      ahead,
      behind,
      usedRemoteFetch,
      message: usedRemoteFetch
        ? null
        : 'This project has no origin remote to fetch; the comparison uses the locally tracked default-branch snapshot, which may be stale.',
      fetchCommand: `git fetch "${workspaceComparison.controlPath}" ${branchName}:${branchName}`,
      diffCommand: `git diff ${defaultBranch}...${branchName}`,
      prCommand: `gh pr create --base ${defaultBranch} --head ${branchName} --title "<summary>" --body "<describe the change>"`
    }
  } catch (error) {
    return unavailableSessionBranchComparison(
      error instanceof Error ? error.message : String(error)
    )
  }
}

function unavailableSessionBranchComparison(message: string): HarnessSessionBranchComparison {
  return {
    available: false,
    sessionBranch: null,
    defaultBranch: null,
    relationship: 'unavailable',
    ahead: 0,
    behind: 0,
    usedRemoteFetch: false,
    message,
    fetchCommand: null,
    diffCommand: null,
    prCommand: null
  }
}

/**
 * Read-only: the changes in a session workspace. The comparison begins at
 * the merge-base so it remains accurate if the base branch moves; using the
 * worktree also includes an agent's uncommitted changes in the live preview.
 */
export async function getSessionDiff(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessSessionDiff> {
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) {
    throw new Refusal(t('errors:gitWorktree.agentHasNoAgent'))
  }
  const { branchName, baseBranch, worktreePath } = session.workspace

  // A worktree whose removal was interrupted (Windows keeps the folder while
  // something holds a file open) has lost its `.git` link. Git calls run from
  // there fail with "not a git repository", which used to strand the session:
  // no diff meant no Accept button. The branch is still intact in the control
  // repository, so review it from there -- there is no live tree left to preview.
  const live = hasWorktreeLink(worktreePath)
  const worktreeGit = simpleGit(live ? worktreePath : ctx.controlDir(project.id))
  const head = live ? 'HEAD' : branchName
  const mergeBase = (await worktreeGit.raw(['merge-base', baseBranch, branchName])).trim()
  const summary = await worktreeGit.diffSummary(live ? [mergeBase] : [mergeBase, head])
  const committedSummary = await worktreeGit.diffSummary([mergeBase, head])
  const workspaceStatus = live ? await worktreeGit.status() : null
  const aheadCount = Number(
    (await worktreeGit.raw(['rev-list', '--count', `${baseBranch}..${head}`])).trim()
  )
  // This is intentionally a bounded, read-only preview. Full diffs can be
  // arbitrarily large and should not make the renderer unresponsive.
  const patchLimit = 200_000
  const rawPatch = await worktreeGit.raw(
    live
      ? ['diff', '--no-ext-diff', '--unified=3', mergeBase]
      : ['diff', '--no-ext-diff', '--unified=3', mergeBase, head]
  )
  const patchTruncated = rawPatch.length > patchLimit

  return {
    branchName,
    baseBranch,
    filesChanged: summary.files.length,
    insertions: summary.insertions,
    deletions: summary.deletions,
    files: summary.files.map((file) =>
      file.binary
        ? { path: file.file, insertions: 0, deletions: 0, binary: true }
        : {
            path: file.file,
            insertions: file.insertions,
            deletions: file.deletions,
            binary: false
          }
    ),
    patch: patchTruncated ? rawPatch.slice(0, patchLimit) : rawPatch,
    patchTruncated,
    committedFilesChanged: committedSummary.files.length,
    committedInsertions: committedSummary.insertions,
    committedDeletions: committedSummary.deletions,
    hasUncommittedChanges: !!workspaceStatus && !workspaceStatus.isClean(),
    uncommittedFiles: workspaceStatus?.files.map((file) => file.path) ?? [],
    mergeReadiness:
      workspaceStatus && !workspaceStatus.isClean()
        ? 'needs_commit'
        : aheadCount > 0
          ? 'ready'
          : 'no_changes',
    mergeReadinessReason:
      workspaceStatus && !workspaceStatus.isClean()
        ? t('errors:gitWorktree.commitDiscardWorkspaceChanges')
        : aheadCount > 0
          ? t('errors:gitWorktree.sessionBranchHasCommitted')
          : t('errors:gitWorktree.sessionBranchHasNo')
  }
}

export interface SessionLeftoverCommit {
  committed: boolean
  /** Paths swept into the commit, or the paths still uncommitted if the commit failed. */
  files: string[]
  /** Why nothing was committed, when `committed` is false and `files` is non-empty. */
  error?: string
}

/**
 * Commit whatever an agent left uncommitted on its own session branch.
 *
 * An embedded agent that edits files and then goes quiet without committing
 * leaves the work unreachable: `mergeSessionWorkspace` refuses a dirty tree, so
 * the only way out is a human discarding the slot -- and slots are the scarce
 * resource the dispatcher blocks on. Sweeping the leftovers into a commit makes
 * the work reviewable instead of stranded.
 *
 * This writes only to the session's own `nexus/session/<id>` branch inside the
 * Nexus data directory. It never touches the human's checkout, and it is not a
 * merge: a human still decides whether these commits land.
 */
export async function commitSessionLeftovers(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  message: string
): Promise<SessionLeftoverCommit> {
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) return { committed: false, files: [] }

  const git = simpleGit(session.workspace.worktreePath)
  const status = await git.status()
  if (status.isClean()) return { committed: false, files: [] }

  const files = status.files.map((file) => file.path)
  try {
    await git.raw(['add', '-A'])
    // -A can still stage nothing if everything dirty is covered by
    // .git/info/exclude (the Nexus runtime files), and `git commit` with no
    // staged change fails rather than making an empty commit.
    const staged = (await git.raw(['diff', '--cached', '--name-only'])).trim()
    if (!staged) return { committed: false, files: [] }
    // Deliberately NOT --no-verify: the project's commit policy still applies.
    // Bypassing it here would be a standing hole -- make a policy-violating
    // edit, go idle, and Nexus commits it for you. A rejection leaves the work
    // uncommitted and says so, which is a reviewable state, not a silent one.
    await git.raw(['commit', '-m', message])
    return { committed: true, files }
  } catch (error) {
    try {
      // Leave the index as we found it. A rejected rescue that still left
      // everything staged would make the workspace's state misleading to the
      // human who has to deal with it.
      await git.raw(['reset'])
    } catch {
      // Nothing more to do; the failure below is the one worth reporting.
    }
    return {
      committed: false,
      files,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/**
 * Human-confirmed recovery: reproduce a merge conflict in a separate Nexus
 * worktree. The watched project's branch is never checked out, merged, or
 * modified by this method; the agent branch also remains untouched.
 */
export async function prepareMergeReview(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessMergeReviewWorkspace> {
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) throw new Refusal(t('errors:gitWorktree.agentHasNoAgent2'))
  const { branchName, baseBranch } = session.workspace
  const reviewBranch = `nexus/merge-review/${sessionId}`
  const reviewPath = ctx.mergeReviewDir(project.id, sessionId)
  const git = simpleGit(await ensureControlRepository(ctx, project))

  if (!fs.existsSync(reviewPath)) {
    fs.mkdirSync(path.dirname(reviewPath), { recursive: true })
    await git.raw(['worktree', 'add', reviewPath, '-b', reviewBranch, baseBranch])
    const reviewGit = simpleGit(reviewPath)
    try {
      await reviewGit.merge(['--no-commit', '--no-ff', branchName])
    } catch {
      // Expected for a conflict. Leave it intact in this isolated worktree.
    }
  }
  const reviewGit = simpleGit(reviewPath)
  const conflictFiles = (await reviewGit.raw(['diff', '--name-only', '--diff-filter=U']))
    .split(/\r?\n/)
    .map((file) => file.trim())
    .filter(Boolean)
  return { branchName: reviewBranch, worktreePath: reviewPath, conflictFiles }
}

export async function getHumanControlReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<HumanControlReconciliation> {
  const metadata = loadHumanReconciliation(ctx, project)
  if (!metadata) return inactiveReconciliation(null)
  if (!isWithinRoot(metadata.worktreePath, ctx.humanReconciliationDir(project.id))) {
    return inactiveReconciliation('Recorded reconciliation workspace is outside Nexus storage.')
  }
  if (!fs.existsSync(metadata.worktreePath)) {
    return {
      ...inactiveReconciliation(
        'The recorded reconciliation workspace is missing; discard the stale record.'
      ),
      active: true,
      stale: true,
      branchName: metadata.branchName,
      originalControlCommit: metadata.originalControlCommit,
      humanCommit: metadata.humanCommit,
      humanBranch: metadata.humanBranch
    }
  }
  const controlPath = await ensureControlRepository(ctx, project)
  const [human, controlCommit, status] = await Promise.all([
    readHumanCheckoutFreshness(project, controlPath),
    simpleGit(controlPath).revparse(['nexus/control']),
    simpleGit(metadata.worktreePath).status()
  ])
  const stale =
    human.dirty ||
    human.branch !== metadata.humanBranch ||
    human.commit !== metadata.humanCommit ||
    controlCommit.trim() !== metadata.originalControlCommit
  const unresolved = await unmergedPaths(simpleGit(metadata.worktreePath))
  const changed = new Set([...status.modified, ...status.staged])
  // Older records predate the persisted conflict list. Capture the real
  // unmerged paths while they are still available rather than presenting
  // every cleanly merged file as though it needs human attention.
  const recordedConflicts = metadata.conflictFiles ?? unresolved
  if (!metadata.conflictFiles && recordedConflicts.length > 0) {
    metadata.conflictFiles = recordedConflicts
    saveHumanReconciliation(ctx, metadata)
  }
  return {
    active: true,
    stale,
    message: stale
      ? 'The captured human or Nexus control commit changed; discard and prepare a new resolution.'
      : null,
    worktreePath: metadata.worktreePath,
    branchName: metadata.branchName,
    originalControlCommit: metadata.originalControlCommit,
    humanCommit: metadata.humanCommit,
    humanBranch: metadata.humanBranch,
    conflictFiles: [...new Set(recordedConflicts)].sort().map((file) => ({
      path: file,
      state: unresolved.includes(file) ? 'unresolved' : changed.has(file) ? 'modified' : 'resolved'
    }))
  }
}

export async function prepareHumanControlReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<HumanControlReconciliation> {
  const existing = await getHumanControlReconciliation(ctx, project)
  if (existing.active) return existing
  const controlPath = await ensureControlRepository(ctx, project)
  const freshness = await readHumanCheckoutFreshness(project, controlPath)
  if (freshness.dirty)
    throw new Refusal(
      'Your folder has uncommitted changes. Commit or stash them first; only committed work can be imported.'
    )
  if (freshness.relationship !== 'diverged')
    throw new Refusal(t('errors:gitWorktree.reconciliationOnlyNeededWhen'))
  const controlGit = simpleGit(controlPath)
  await ensureCleanControlForHumanOperation(controlGit, controlPath)
  const originalControlCommit = (await controlGit.revparse(['nexus/control'])).trim()
  const branchName = `nexus/human-reconciliation/${createReconciliationId(project.id, freshness.commit)}`
  const worktreePath = ctx.humanReconciliationDir(project.id)
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true })
  try {
    await controlGit.raw(['worktree', 'add', worktreePath, '-b', branchName, originalControlCommit])
  } catch (error) {
    throw new Error(
      t('errors:gitWorktree.failedCreateNexusReconciliation', {
        boundedGitError: boundedGitError(error)
      })
    )
  }
  if (!fs.existsSync(worktreePath)) {
    throw new Error(t('errors:gitWorktree.nexusCouldNotCreate'))
  }
  const metadata: StoredHumanReconciliation = {
    projectId: project.id,
    worktreePath,
    branchName,
    originalControlCommit,
    humanCommit: freshness.commit,
    humanBranch: freshness.branch,
    createdAt: new Date().toISOString()
  }
  saveHumanReconciliation(ctx, metadata)
  const scratch = simpleGit(worktreePath)
  try {
    await scratch.raw([
      'merge',
      '--no-ff',
      '--no-edit',
      '-m',
      `Reconcile human checkout: ${freshness.branch} (${freshness.commit.slice(0, 8)})`,
      `refs/remotes/nexus-human/${freshness.branch}`
    ])
  } catch {
    // simple-git versions differ on whether a merge conflict rejects raw().
    // The index, not stderr or promise shape, is the authority.
  }
  const conflicts = await unmergedPaths(scratch)
  metadata.conflictFiles = conflicts
  saveHumanReconciliation(ctx, metadata)
  if (conflicts.length > 0) return getHumanControlReconciliation(ctx, project)
  try {
    // A non-conflicting merge should never strand the user in review; undo
    // the scratch and fast-forward the already-validated merge result.
    const result = (await scratch.revparse(['HEAD'])).trim()
    const [containsControl, containsHuman] = await Promise.all([
      isAncestor(controlGit, originalControlCommit, result),
      isAncestor(controlGit, freshness.commit, result)
    ])
    if (!containsControl || !containsHuman) {
      throw new Error('Automatic reconciliation result did not contain both captured histories.')
    }
    await controlGit.raw(['merge', '--ff-only', result])
    await discardHumanControlReconciliation(ctx, project)
    return await getHumanControlReconciliation(ctx, project)
  } catch (error) {
    await discardHumanControlReconciliation(ctx, project)
    throw new Error(
      t('errors:gitWorktree.importCouldNotStart2', { boundedGitError: boundedGitError(error) })
    )
  }
}

export async function readHumanControlConflict(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string
): Promise<HumanControlConflict> {
  const metadata = requireHumanReconciliation(ctx, project)
  const state = await getHumanControlReconciliation(ctx, project)
  if (!state.conflictFiles.some((file) => file.path === relativePath))
    throw new Refusal(t('errors:gitWorktree.fileNotPartReconciliation'))
  const git = simpleGit(metadata.worktreePath)
  const readStage = async (stage: string) => {
    try {
      return await git.raw(['show', `:${stage}:${relativePath}`])
    } catch {
      return null
    }
  }
  return {
    path: relativePath,
    base: await readStage('1'),
    nexus: await readStage('2'),
    human: await readStage('3'),
    result: fs.existsSync(path.join(metadata.worktreePath, relativePath))
      ? fs.readFileSync(path.join(metadata.worktreePath, relativePath), 'utf8')
      : ''
  }
}

export async function writeHumanControlResolution(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string,
  content: string
): Promise<HumanControlReconciliation> {
  const metadata = requireHumanReconciliation(ctx, project)
  assertRecordedConflict(await getHumanControlReconciliation(ctx, project), relativePath)
  const target = path.resolve(metadata.worktreePath, relativePath)
  if (!isWithinRoot(target, metadata.worktreePath))
    throw new Refusal('Invalid reconciliation path.')
  fs.writeFileSync(target, content, 'utf8')
  return getHumanControlReconciliation(ctx, project)
}

export async function acceptHumanControlConflictSide(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string,
  side: 'human' | 'nexus' | 'both'
): Promise<HumanControlReconciliation> {
  const metadata = requireHumanReconciliation(ctx, project)
  const conflict = await readHumanControlConflict(ctx, project, relativePath)
  const content =
    side === 'human'
      ? conflict.human
      : side === 'nexus'
        ? conflict.nexus
        : `${conflict.nexus ?? ''}${conflict.human ?? ''}`
  if (content === null) {
    // A missing stage with a common base means that side deleted the file.
    // Selecting it is a complete resolution because there is no text result
    // left to edit or save.
    if (conflict.base === null) throw new Refusal('The requested conflict side is unavailable.')
    await simpleGit(metadata.worktreePath).raw(['rm', '--', relativePath])
    return getHumanControlReconciliation(ctx, project)
  }
  fs.writeFileSync(path.join(metadata.worktreePath, relativePath), content, 'utf8')
  return getHumanControlReconciliation(ctx, project)
}

export async function markHumanControlConflictResolved(
  ctx: HarnessContext,
  project: WatchedProject,
  relativePath: string
): Promise<HumanControlReconciliation> {
  const metadata = requireHumanReconciliation(ctx, project)
  const current = await getHumanControlReconciliation(ctx, project)
  assertRecordedConflict(current, relativePath)
  // Some choices (notably accepting a deletion) stage a complete resolution
  // themselves. Treat the renderer's follow-up mark request as idempotent.
  if (current.conflictFiles.find((file) => file.path === relativePath)?.state !== 'unresolved')
    return current
  const target = path.join(metadata.worktreePath, relativePath)
  const git = simpleGit(metadata.worktreePath)
  if (fs.existsSync(target)) {
    const content = fs.readFileSync(target, 'utf8')
    if (/^(<<<<<<<|=======|>>>>>>>)/m.test(content))
      throw new Refusal(t('errors:gitWorktree.removeConflictMarkersBefore'))
    await git.add([relativePath])
  } else {
    // Deletion is a valid resolution for edit/delete conflicts. Stage it
    // explicitly without attempting to read a file that no longer exists.
    await git.raw(['add', '-u', '--', relativePath])
  }
  return getHumanControlReconciliation(ctx, project)
}

export async function applyHumanControlReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<NexusWorkspaceComparison> {
  const metadata = requireHumanReconciliation(ctx, project)
  const state = await getHumanControlReconciliation(ctx, project)
  if (state.stale) throw new Refusal(state.message!)
  const scratch = simpleGit(metadata.worktreePath)
  if ((await unmergedPaths(scratch)).length)
    throw new Refusal(t('errors:gitWorktree.resolveExplicitlyMarkEvery'))
  const status = await scratch.status()
  const unstaged = (await scratch.raw(['diff', '--name-only'])).trim()
  if (unstaged || status.not_added.length) {
    throw new Refusal(t('errors:gitWorktree.saveExplicitlyMarkEvery'))
  }
  if (!status.isClean())
    await scratch.commit('Reconcile committed human checkout with Nexus control')
  const result = (await scratch.revparse(['HEAD'])).trim()
  const control = simpleGit(await ensureControlRepository(ctx, project))
  const [hasControl, hasHuman] = await Promise.all([
    isAncestor(control, metadata.originalControlCommit, result),
    isAncestor(control, metadata.humanCommit, result)
  ])
  if (!hasControl || !hasHuman)
    throw new Error('Reconciliation result does not contain both captured histories.')
  await control.raw(['merge', '--ff-only', result])
  await discardHumanControlReconciliation(ctx, project)
  return getWorkspaceComparison(ctx, project)
}

export async function discardHumanControlReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<void> {
  const metadata = loadHumanReconciliation(ctx, project)
  if (!metadata) return
  const root = ctx.humanReconciliationDir(project.id)
  if (
    !isWithinRoot(metadata.worktreePath, root) ||
    !metadata.branchName.startsWith('nexus/human-reconciliation/')
  )
    throw new Refusal('Refusing to discard an untrusted reconciliation workspace.')
  const control = simpleGit(await ensureControlRepository(ctx, project))
  if (fs.existsSync(metadata.worktreePath))
    await control.raw(['worktree', 'remove', '--force', metadata.worktreePath])
  try {
    await control.raw(['branch', '-D', metadata.branchName])
  } catch {
    /* worktree removal may have pruned it */
  }
  fs.rmSync(ctx.humanReconciliationMetadataPath(project.id), { force: true })
}

function createReconciliationId(projectId: string, commit: string): string {
  return `${projectId.replace(/[^a-z0-9]/gi, '').slice(0, 12)}-${commit.slice(0, 8)}`
}
function inactiveReconciliation(message: string | null): HumanControlReconciliation {
  return {
    active: false,
    stale: false,
    message,
    worktreePath: null,
    branchName: null,
    originalControlCommit: null,
    humanCommit: null,
    humanBranch: null,
    conflictFiles: []
  }
}
function loadHumanReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): StoredHumanReconciliation | null {
  try {
    const item = JSON.parse(
      fs.readFileSync(ctx.humanReconciliationMetadataPath(project.id), 'utf8')
    ) as StoredHumanReconciliation
    return item.projectId === project.id ? item : null
  } catch {
    return null
  }
}
function saveHumanReconciliation(ctx: HarnessContext, item: StoredHumanReconciliation): void {
  fs.writeFileSync(
    ctx.humanReconciliationMetadataPath(item.projectId),
    JSON.stringify(item, null, 2),
    'utf8'
  )
}
function requireHumanReconciliation(
  ctx: HarnessContext,
  project: WatchedProject
): StoredHumanReconciliation {
  const item = loadHumanReconciliation(ctx, project)
  if (!item) throw new Refusal(t('errors:gitWorktree.noActiveHumanControl'))
  return item
}
function assertRecordedConflict(state: HumanControlReconciliation, relativePath: string): void {
  if (!state.conflictFiles.some((file) => file.path === relativePath))
    throw new Refusal(t('errors:gitWorktree.fileNotPartReconciliation'))
}

/**
 * Human-confirmed: merges only into Nexus's private `nexus/control`
 * integration branch. The watched checkout is never merged or modified.
 */
export async function mergeSessionWorkspace(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessSession> {
  await stopWorkspaceSetup(ctx, sessionId)
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) {
    throw new Refusal(t('errors:gitWorktree.agentHasNoAgent3'))
  }
  const { branchName, worktreePath, baseBranch, slotId } = session.workspace

  const git = simpleGit(await ensureControlRepository(ctx, project))
  const status = await git.status()
  if (!status.isClean()) {
    throw new Refusal(t('errors:gitWorktree.cannotAcceptChangesHas', { nexusCopy: nexusCopy() }))
  }
  const currentBranch = (await git.branch()).current
  if (currentBranch !== baseBranch) {
    throw new Refusal(
      t('errors:gitWorktree.cannotAcceptChangesNot', {
        nexusCopy: nexusCopy(),
        currentBranch,
        baseBranch
      })
    )
  }

  // A merge only imports commits. Removing a dirty worktree afterwards would
  // destroy staged, unstaged, or untracked agent work, even when the branch
  // also has commits. Reject before starting any merge in every dirty case.
  if (hasWorktreeLink(worktreePath) && !(await simpleGit(worktreePath).status()).isClean()) {
    throw new Refusal(t('errors:gitWorktree.cannotAcceptChangesAgent', { branchName }))
  }

  // A session branch with no commits makes `git merge --no-ff` a no-op that
  // still exits 0 ("Already up to date"). That is a real outcome, not an
  // error: an agent can finish a task legitimately without changing code
  // (an investigation, a question answered, work that was already done).
  // The dirty-worktree check above already rejected the dangerous case, so
  // reaching here with no commits means there is nothing to lose -- accept
  // the session as reviewed-with-no-changes and let its task settle
  // complete. Refusing instead used to deadlock the queue: merge was
  // impossible and discard releases the task back to pending, so anything
  // depending on it could never be approved.
  // The run history reads the branch's commits before the merge takes them (R5.3).
  await recordSessionWork(ctx, project.id, sessionId, { branchName, baseBranch })
  const aheadCount = Number(
    (await git.raw(['rev-list', '--count', `${baseBranch}..${branchName}`])).trim()
  )

  if (aheadCount > 0) {
    try {
      await git.merge(['--no-ff', branchName, '-m', `Merge agent session: ${session.title}`])
    } catch (error) {
      // Read what conflicted, and which side changed it, before the abort clears it.
      let files: MergeConflictFile[] = []
      try {
        files = parseUnmergedStatus(await git.raw(['status', '--porcelain=v1', '-z']))
      } catch {
        // Without the list this is reported as a failed merge below.
      }
      try {
        await git.raw(['merge', '--abort'])
      } catch {
        // Nothing to abort (e.g. the failure happened before a merge actually started) - fine.
      }
      const details = `Agent branch "${branchName}", ${BRAND.name} copy branch "${baseBranch}". ${error instanceof Error ? error.message : String(error)}`
      if (files.length > 0) throw new MergeConflictRefusal({ files, details })
      throw new Error(withErrorDetails(t('errors:gitWorktree.acceptFailed'), details))
    }
  }

  // Before the session's own worktree, so a review copy still holding the
  // session branch checked out cannot block removing it.
  await discardMergeReview(ctx, project, sessionId)
  await removeWorktreeAndBranch(git, worktreePath, branchName)
  ctx.releaseWorkspaceSlot(project, slotId)

  let updated: StoredSession | undefined
  ctx.mutate(project, (next) => {
    updated = requireSession(next, sessionId)
    updated.status = 'done'
    updated.statusNote =
      aheadCount > 0 ? `Merged into ${baseBranch}` : 'Accepted with no code changes'
    updated.lastUpdate = new Date().toISOString()
    settleSessionTasks(next, sessionId, 'complete')
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(
    project,
    'session_end',
    updated,
    aheadCount > 0
      ? `Merged session "${updated.title}" into ${baseBranch}`
      : `Accepted session "${updated.title}" with no code changes`
  )
  return toSession(updated)
}

/** Human-confirmed: commits all current changes in the session's isolated worktree. */
export async function commitSessionWorkspace(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  message: string
): Promise<HarnessSession> {
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) throw new Refusal(t('errors:gitWorktree.agentHasNoAgent4'))
  const trimmedMessage = message.trim()
  if (!trimmedMessage) throw new Refusal(t('errors:gitWorktree.commitMessageRequired'))
  const git = simpleGit(session.workspace.worktreePath)
  const status = await git.status()
  if (status.isClean()) throw new Refusal(t('errors:gitWorktree.thereNoChangesAgent'))
  const protectedFiles = status.files
    .map((file) => file.path)
    .filter((file) =>
      NEXUS_SCRATCH_PATHS.some((entry) => file === entry || file.startsWith(`${entry}/`))
    )
  if (protectedFiles.length) {
    throw new Refusal(
      t('errors:gitWorktree.nexusRuntimeFilesCannot', { join: protectedFiles.join(', ') })
    )
  }
  await git.add('.')
  await git.commit(trimmedMessage)
  return toSession(session)
}

/**
 * Human-confirmed: discards a session's branch and worktree without
 * merging anything. Nothing the agent did ever reaches the watched project.
 */
export async function discardSessionWorkspace(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<HarnessSession> {
  // Its installer, if still running, holds files in the worktree we are about to remove.
  await stopWorkspaceSetup(ctx, sessionId)
  const state = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(state, sessionId)
  if (!session.workspace) {
    throw new Refusal(t('errors:gitWorktree.agentHasNoAgent5'))
  }
  const { branchName, worktreePath, slotId } = session.workspace

  const git = simpleGit(await ensureControlRepository(ctx, project))
  // The run history reads the branch's commits before it goes (R5.3).
  await recordSessionWork(ctx, project.id, sessionId, session.workspace)
  await discardMergeReview(ctx, project, sessionId)
  await removeWorktreeAndBranch(git, worktreePath, branchName)
  ctx.releaseWorkspaceSlot(project, slotId)

  let updated: StoredSession | undefined
  ctx.mutate(project, (next) => {
    updated = requireSession(next, sessionId)
    updated.status = 'done'
    updated.statusNote = 'Discarded'
    updated.lastUpdate = new Date().toISOString()
    settleSessionTasks(next, sessionId, 'release')
    // A session in review has already filed its report, which settled its task
    // as complete -- so 'release' alone skipped it and discard/reject-retry left
    // the task looking finished with its work thrown away. Reopen it.
    for (const task of next.tasks) {
      if (task.status !== 'complete' || task.claimedBy !== sessionId) continue
      task.status = 'pending'
      task.claimedBy = null
      task.reservedBy = null
      delete task.report
    }
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(project, 'session_end', updated, `Discarded session "${updated.title}"`)
  return toSession(updated)
}

/**
 * Human-confirmed: rejects an agent's finished work and says what happens to
 * the task next.
 *
 * Review had two exits and neither carried a verdict: accept took the work, and
 * discard threw the branch away silently, leaving the task back in the queue
 * with no record of why the last attempt was no good -- so the next agent
 * repeated it. Rejection is discard plus that record, plus the one decision
 * only a human can make: try again, hand it back to planning, or stop.
 *
 * Nothing here is automatic. Nexus does not re-plan the queue on its own.
 */
export async function rejectSessionWorkspace(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  reason: string,
  disposition: HarnessTaskRejection['disposition'],
  /** "Run again with…" (D42): the next run's model and effort, already validated. Retry only. */
  runAgainWith?: AgentRunChoice
): Promise<HarnessSession> {
  const trimmedReason = reason.trim()
  if (!trimmedReason) throw new Refusal(t('errors:gitWorktree.reasonRequiredRejectAgents'))

  const before = ctx.loadState(project.id) ?? emptyState()
  const session = requireSession(before, sessionId)
  // Captured before the discard, which clears the claim. A session that ended
  // blocked, failed or interrupted has already handed its task back, so the
  // claim is gone; its own task id is the fallback. Without it the reason and
  // the retry were silently dropped for exactly the sessions most often rejected.
  const taskId =
    before.tasks.find((task) => task.claimedBy === sessionId || task.reservedBy === sessionId)
      ?.id ?? session.taskId

  // Discard does the destructive half: worktree and branch gone, slot freed,
  // task released back to pending.
  await discardSessionWorkspace(ctx, project, sessionId)

  let updated: StoredSession | undefined
  ctx.mutate(project, (next) => {
    updated = requireSession(next, sessionId)
    updated.statusNote = `Rejected: ${trimmedReason}`
    updated.lastUpdate = new Date().toISOString()
    const task = taskId ? next.tasks.find((candidate) => candidate.id === taskId) : undefined
    if (!task) return
    task.rejections = [
      ...(task.rejections ?? []),
      {
        reason: trimmedReason,
        rejectedAt: new Date().toISOString(),
        disposition,
        sessionId
      }
    ]
    // The reason has to reach whoever works this next, and for an agent that
    // means the task details it is handed -- not a note in a UI it never sees.
    task.details = `${task.details}

[Rejected attempt ${task.rejections.length}] ${trimmedReason}`.slice(0, 8000)
    // "Retry" is a decision to run it again, including a task Nexus held
    // because its agent reported a blocker: left held, it never would.
    task.hold = disposition === 'hold'
    if (disposition === 'retry' && runAgainWith) {
      if (runAgainWith.model) task.model = runAgainWith.model
      else delete task.model
      if (runAgainWith.effort) task.effort = runAgainWith.effort
      else delete task.effort
    }
    if (disposition === 'rework') {
      // Back to planning: the queue entry goes away and the work item returns
      // to Ready, where a human can revise it before queuing it again.
      task.status = 'cancelled'
      task.claimedBy = null
      task.reservedBy = null
    }
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(
    project,
    'session_end',
    updated,
    `Rejected session "${updated.title}" (${disposition}): ${trimmedReason}`
  )
  return toSession(updated)
}

/**
 * Whether `worktreePath` is still a working Git checkout. Only the existence of
 * its `.git` link counts: without it, Git walks up to the parent directories, so
 * a folder left behind by an interrupted removal is not a worktree, even though
 * it is still on disk.
 */
function hasWorktreeLink(worktreePath: string): boolean {
  return fs.existsSync(path.join(worktreePath, '.git'))
}

export async function removeWorktreeAndBranch(
  git: ReturnType<typeof simpleGit>,
  worktreePath: string,
  branchName: string
): Promise<void> {
  // Anything still running from the worktree (a dev server the agent left up)
  // keeps files open, and Windows then refuses to delete the folder.
  await stopWorkspaceProcesses(worktreePath)
  try {
    await git.raw(['worktree', 'remove', worktreePath, '--force'])
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // git refuses with exactly this message (--force does not override it)
    // when it has no record of worktreePath as a worktree at all. If the
    // directory is also gone from disk, the goal state ("this worktree no
    // longer exists") already holds -- most likely its registration was
    // lost outside the normal discard flow (e.g. manual filesystem
    // cleanup), not a real failure to surface. Don't swallow the error for
    // any other cause, including a worktree git still knows about.
    if (/is not a working tree/i.test(message) && !fs.existsSync(worktreePath)) {
      // Nothing left to remove -- fall through to branch cleanup below.
    } else if (/is not a working tree/i.test(message) && !hasWorktreeLink(worktreePath)) {
      // An earlier removal unregistered the worktree and deleted its `.git`
      // link, but Windows kept the folder because a file was still open. What
      // is left is plain leftover files inside Nexus data, so finish the job.
      try {
        await git.raw(['worktree', 'prune'])
        fs.rmSync(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch (rmError) {
        throw new Error(
          `Could not remove the leftover agent workspace folder (${worktreePath}); a process may still have files open there. Close it and try again. (${rmError instanceof Error ? rmError.message : String(rmError)})`
        )
      }
    } else {
      throw new Error(t('errors:gitWorktree.couldNotRemoveAgent', { message }))
    }
  }
  try {
    await git.raw(['branch', '-D', branchName])
  } catch {
    // The branch may already be gone (e.g. worktree remove pruned it on some git versions) - not fatal.
  }
}

/**
 * Tears down the scratch worktree `prepareMergeReview` may have left behind
 * for this session. Both the worktree and its `nexus/merge-review/*` branch
 * are pure scratch - a copy of the base branch carrying an uncommitted merge
 * attempt - so discarding them loses nothing the user authored. Best-effort:
 * a session's merge or discard must not fail because its throwaway review
 * copy could not be cleaned up.
 */
export async function discardMergeReview(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<void> {
  const reviewPath = ctx.mergeReviewDir(project.id, sessionId)
  if (!fs.existsSync(reviewPath)) return
  const controlPath = ctx.controlDir(project.id)
  if (!fs.existsSync(controlPath)) return
  const git = simpleGit(controlPath)
  try {
    await git.raw(['worktree', 'remove', reviewPath, '--force'])
  } catch (error) {
    console.warn(
      `[HarnessService] Failed to remove merge-review worktree (${reviewPath}): ${error instanceof Error ? error.message : String(error)}`
    )
    return
  }
  try {
    await git.raw(['branch', '-D', `nexus/merge-review/${sessionId}`])
  } catch {
    // Already pruned along with the worktree on some git versions - not fatal.
  }
}

/**
 * Unregisters every worktree this service placed under NEXUS_USER_DATA from
 * `project`'s Git repository, then prunes registrations whose directories
 * are already gone. Called when a project leaves Nexus: without it the
 * project keeps `.git/worktrees` entries pointing into a data directory
 * Nexus no longer tracks, which `git worktree list` then reports forever.
 *
 * Derived from `git worktree list` rather than from stored state, so it also
 * cleans up after a data directory that was moved, wiped, or re-keyed - the
 * exact case where stored state can no longer name what it created.
 *
 * Branches are deliberately left alone. A `nexus/session/*` branch lives in
 * the user's own repository and may carry commits an agent authored; those
 * are only deleted by an explicit merge or discard. Returns the branch names
 * left behind so callers can tell the user where that work went.
 */
export async function releaseProjectWorktrees(
  ctx: HarnessContext,
  project: WatchedProject
): Promise<string[]> {
  const controlPath = ctx.controlDir(project.id)
  if (!fs.existsSync(controlPath)) return []
  const git = simpleGit(controlPath)
  try {
    if (!(await git.checkIsRepo())) return []
  } catch {
    return []
  }

  const retainedBranches: string[] = []
  let listing: string
  try {
    listing = await git.raw(['worktree', 'list', '--porcelain'])
  } catch {
    return []
  }

  for (const entry of parseWorktreeListing(listing)) {
    // Never the project's own checkout, whatever else is true of it.
    if (pathsEqual(entry.worktreePath, controlPath)) continue
    // A `nexus/*` branch is Nexus-created by construction, so it identifies
    // our worktrees even when they were provisioned by a data directory
    // this instance knows nothing about. The root check additionally covers
    // a worktree of ours left detached or on a renamed branch.
    const isOurs =
      isNexusSessionBranch(entry.branchName) || isWithinRoot(entry.worktreePath, ctx.root)
    if (!isOurs) continue
    try {
      await git.raw(['worktree', 'remove', entry.worktreePath, '--force'])
      if (entry.branchName) retainedBranches.push(entry.branchName)
    } catch (error) {
      console.warn(
        `[HarnessService] Failed to remove worktree (${entry.worktreePath}): ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  try {
    await git.raw(['worktree', 'prune'])
  } catch {
    // Pruning is a tidy-up over the removals above, not a correctness step.
  }
  return retainedBranches
}

/**
 * Commits on a run's branch and the files they change, read from the private
 * control repository for the run history (R5.3). Read-only.
 */
export async function sessionWorkCounts(
  ctx: HarnessContext,
  projectId: string,
  workspace: { branchName: string; baseBranch: string }
): Promise<{ commits: number; filesChanged: number }> {
  const git = simpleGit(ctx.controlDir(projectId))
  const range = `${workspace.baseBranch}..${workspace.branchName}`
  const commits = Number((await git.raw(['rev-list', '--count', range])).trim())
  const names = await git.raw([
    'diff',
    '--name-only',
    `${workspace.baseBranch}...${workspace.branchName}`
  ])
  return {
    commits: Number.isFinite(commits) ? commits : 0,
    filesChanged: names.split('\n').filter((line) => line.trim().length > 0).length
  }
}

/**
 * Writes a run's commits and files into the run history while its branch
 * still exists. Best effort: the history keeps the report's file count when
 * Git cannot be read.
 */
export async function recordSessionWork(
  ctx: HarnessContext,
  projectId: string,
  sessionId: string,
  workspace: { branchName: string; baseBranch: string }
): Promise<void> {
  const repository = ctx.database.agentRuns
  if (!repository) return
  try {
    const { commits, filesChanged } = await sessionWorkCounts(ctx, projectId, workspace)
    repository.setWork(sessionId, commits, filesChanged)
  } catch {
    // The branch is already gone, or Git could not be read.
  }
}
