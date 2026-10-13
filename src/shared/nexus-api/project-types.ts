import type { AgentUsageLimits, ProjectAutoDispatchConfig } from './harness-types'
import type { AgentSetupSetting } from '../workspace-setup'
import type { EstimateUnit } from './people-types'
import { t } from '../i18n'

// ─── Project Types ──────────────────────────────────────────────────────────

export interface WatchedProject {
  id: string
  name: string
  /** The linked folder, or null for a project that lives only in Nexus (D4). Read it through `projectFolder` or `requireProjectFolder`. */
  path: string | null
  color: string
  enabled: boolean
  customIgnorePatterns: string[]
  notes: string
  tags: string[]
  addedAt: number
  lastActivity: number | null
  /** Bearer token external agent processes use to authenticate against the harness HTTP API for this project. */
  harnessToken: string
  /** Optional, human-issued bearer token for the loopback automation API. */
  automationToken?: string
  /** Rules enforced by Git hooks in Nexus-provisioned agent workspaces only. */
  harnessCommitRules?: HarnessCommitRule[]
  /** Per-project automatic dispatcher configuration for embedded agent sessions. */
  autoDispatch?: ProjectAutoDispatchConfig
  /** How this project's task estimates count (D22). Config migration 6 sets `'points'`. */
  estimateUnit?: EstimateUnit
  /** "Nexus AI can read this project" (P7.1). Config migration 8 writes true; read it through `projectAiAccess`. */
  aiAccess?: boolean
  /** Whether Nexus AI plans for coding agents or for people. Config migration 8 writes 'auto'; read it through `projectAiProfile`. */
  aiProfile?: 'auto' | 'software' | 'general'
  /** Owner-written markdown every coding agent on this project receives (D25). Config migration 9 writes ''; read it through `resolveProjectConventions`. */
  agentConventions?: string
  /**
   * How a new agent workspace is prepared before the agent starts (dependency
   * install). Missing means `auto`. Read it through `resolveWorkspaceSetup`.
   * Never exposed on the harness API: a coding agent must not choose the
   * command Nexus runs.
   */
  agentSetup?: AgentSetupSetting
  /**
   * Token limits per day and per month for the built-in agent (R5.3, D43).
   * Config migration 17 writes none; read it through `normalizeAgentLimits`.
   * Set in the app only: the automation API can read them, never change them.
   */
  agentLimits?: AgentUsageLimits
  /**
   * The project's GitHub repository as `owner/repo` (R4.4, D40), or '' for
   * none: what a `#123` link and Import from GitHub issues mean. Config
   * migration 18 writes ''. Saved through `normalizeGithubRepositorySetting`.
   */
  githubRepository?: string
}

/** The longest project conventions text a project may hold (D25). */
export const MAX_PROJECT_CONVENTIONS_LENGTH = 20_000

/**
 * A project as the renderer sees it: no tokens. The harness and automation
 * tokens stay in the main process (built by `toRendererProject`), which
 * builds every prompt that carries one; a screen that must show a token asks
 * for it with `revealProjectToken`.
 */
export type RendererProject = Omit<WatchedProject, 'harnessToken' | 'automationToken'> & {
  hasAutomationToken: boolean
}

/** What the renderer may change on a project: never its id, tokens or folder. */
export type RendererProjectUpdate = Partial<
  Omit<WatchedProject, 'id' | 'path' | 'harnessToken' | 'automationToken'>
>

/** Which of a project's two tokens a reveal or copy call means. */
export type ProjectTokenKind = 'harness' | 'automation'

/** The two ways an AI assistant connects over MCP (D39). */
export type McpClientForm = 'http' | 'stdio'

/**
 * How to connect an AI assistant to a project over MCP, for Settings ›
 * Connections. The HTTP configuration carries the token, so it is masked;
 * Copy has main build the full text.
 */
export interface McpConnection {
  url: string
  /** The stdio launcher as one command line. */
  command: string
  httpConfig: string
  stdioConfig: string
}

export type HarnessCommitRuleKind =
  'forbid-path' | 'require-path' | 'forbid-content' | 'require-content'

/**
 * A small, intentionally predictable policy language for agent commits.
 * `pathPattern` is a Git-style glob such as `src/**` or `*.env`; content
 * rules evaluate their regular expression only against staged matching files.
 */
export interface HarnessCommitRule {
  id: string
  enabled: boolean
  kind: HarnessCommitRuleKind
  pathPattern: string
  contentPattern?: string
  errorMessage: string
}

const HARNESS_COMMIT_RULE_KINDS: HarnessCommitRuleKind[] = [
  'forbid-path',
  'require-path',
  'forbid-content',
  'require-content'
]

/** Validates and normalizes rule data before it is persisted or installed in a hook. */
export function normalizeHarnessCommitRules(value: unknown): HarnessCommitRule[] {
  if (!Array.isArray(value)) throw new Error(t('errors:projectTypes.commitRulesMustArray'))
  if (value.length > 100) throw new Error(t('errors:projectTypes.projectCanHaveMost'))

  const ids = new Set<string>()
  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error(t('errors:projectTypes.commitRuleMustObject', { number: index + 1 }))
    }
    const rule = candidate as Record<string, unknown>
    const id = typeof rule.id === 'string' ? rule.id.trim() : ''
    const kind = rule.kind
    const pathPattern = typeof rule.pathPattern === 'string' ? rule.pathPattern.trim() : ''
    const errorMessage = typeof rule.errorMessage === 'string' ? rule.errorMessage.trim() : ''
    const contentPattern =
      typeof rule.contentPattern === 'string' ? rule.contentPattern.trim() : undefined
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
      throw new Error(t('errors:projectTypes.commitRuleNeedsId', { number: index + 1 }))
    }
    if (ids.has(id)) throw new Error(t('errors:projectTypes.commitRuleIdDuplicated', { id }))
    ids.add(id)
    if (!HARNESS_COMMIT_RULE_KINDS.includes(kind as HarnessCommitRuleKind)) {
      throw new Error(t('errors:projectTypes.commitRuleHasUnsupported', { id }))
    }
    if (!pathPattern || pathPattern.length > 250) {
      throw new Error(t('errors:projectTypes.commitRuleNeedsPathpattern', { id }))
    }
    if (!errorMessage || errorMessage.length > 500) {
      throw new Error(t('errors:projectTypes.commitRuleNeedsErrormessage', { id }))
    }
    const needsContent = kind === 'forbid-content' || kind === 'require-content'
    if (needsContent && !contentPattern) {
      throw new Error(t('errors:projectTypes.commitRuleNeedsContentpattern', { id }))
    }
    if (!needsContent && contentPattern) {
      throw new Error(t('errors:projectTypes.commitRuleCannotUse', { id }))
    }
    if (contentPattern) {
      try {
        new RegExp(contentPattern)
      } catch {
        throw new Error(t('errors:projectTypes.commitRuleHasInvalid', { id }))
      }
    }
    return {
      id,
      enabled: rule.enabled !== false,
      kind: kind as HarnessCommitRuleKind,
      pathPattern,
      ...(contentPattern ? { contentPattern } : {}),
      errorMessage
    }
  })
}

export interface ProjectRemoval {
  /**
   * `nexus/session/*` branches left in the project's own repository after its
   * worktrees were unregistered. Removing a project never deletes commits an
   * agent authored, so the UI reports these rather than silently dropping them.
   */
  retainedBranches: string[]
}

// ─── New Project Types ──────────────────────────────────────────────────────

export type NewProjectGitignoreTemplate = 'none' | 'general' | 'node' | 'python' | 'dotnet'

/**
 * Where a new project lives (D4): only in Nexus (`null`), in a folder that
 * already exists, or in a new folder Nexus creates and may `git init`.
 */
export type NewProjectFolder =
  null | { kind: 'existing'; path: string } | ({ kind: 'new' } & NewProjectScaffold)

/** What the "New project" wizard asks for. */
export interface NewProjectRequest {
  /** Display name shown in Nexus. */
  name: string
  color: string
  tags: string[]
  /** Saved as the project's notes; also the README text for a new folder. */
  notes: string
  folder: NewProjectFolder
  /** Start from this template (`ProjectTemplateSummary.id`); absent for a blank project (P5.8). */
  templateId?: string
}

/** How a brand-new project folder is created (`folder.kind === 'new'`). */
export interface NewProjectScaffold {
  /** Existing directory the project folder is created inside. */
  parentPath: string
  /** Name of the new folder inside `parentPath`. */
  folderName: string
  /** Run `git init` in the new folder. Agent sessions need a Git repository. */
  initGit: boolean
  addReadme: boolean
  gitignore: NewProjectGitignoreTemplate
  /** Commit the scaffolded files. Only meaningful with `initGit`. */
  initialCommit: boolean
}

/** Environment facts the wizard needs before it asks anything. */
export interface NewProjectDefaults {
  parentPath: string
  gitAvailable: boolean
  /** True when `user.name` and `user.email` resolve, so an initial commit can succeed. */
  gitIdentityConfigured: boolean
  colors: string[]
}

/** Verdict on a prospective `parentPath` + `folderName`; `problem` is user-facing. */
export interface NewProjectLocationCheck {
  projectPath: string
  problem: string | null
}

export interface NewProjectResult<TProject = RendererProject> {
  project: TProject
  createdFiles: string[]
  gitInitialized: boolean
  committed: boolean
  /** The project exists, but one optional step did not complete. */
  warnings: string[]
}

// ─── Watcher Types ──────────────────────────────────────────────────────────

export type FileChangeType = 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir'

export type FileCategory =
  | 'source'
  | 'style'
  | 'markup'
  | 'config'
  | 'documentation'
  | 'build'
  | 'test'
  | 'media'
  | 'dependency'
  | 'other'

export interface WatchEvent {
  id: string
  projectId: string
  timestamp: number
  type: FileChangeType
  relativePath: string
  extension: string
  sizeBytes: number | null
  category: FileCategory
}

export interface WatcherStatus {
  running: boolean
  projects: {
    projectId: string
    watching: boolean
    eventCount: number
    lastEvent: number | null
    error: string | null
  }[]
}

export interface EventQuery {
  projectId?: string
  category?: FileCategory
  type?: FileChangeType
  since?: number
  until?: number
  search?: string
  limit?: number
  offset?: number
}

export interface EventStats {
  totalEvents: number
  eventsByCategory: Record<FileCategory, number>
  eventsByType: Record<FileChangeType, number>
  hotFiles: { path: string; count: number }[]
  eventsPerHour: { hour: number; count: number }[]
}

export interface ExportOptions {
  projectId?: string
  since?: number
  until?: number
  format: 'json' | 'csv'
}

// ─── Git Types ──────────────────────────────────────────────────────────────

export interface GitCommit {
  hash: string
  abbreviatedHash: string
  /** First line of the commit message. */
  message: string
  /** Remaining commit-message text, retained for project-history context. */
  body: string
  author: string
  date: string
  filesChanged: number
  insertions: number
  deletions: number
  /**
   * Relative paths of files touched by this commit, when available from the
   * stat-annotated log. Omitted for commits sourced from persisted event
   * history, which only retains aggregate counts.
   */
  changedFiles?: string[]
}

export interface GitGraphRef {
  /** Branch/tag name, with any `HEAD -> `/`tag: ` decoration prefix stripped from branch names. */
  name: string
  isHead: boolean
  /** True for Nexus-owned `nexus/session/*` or `nexus/merge-review/*` branches. */
  isSessionBranch: boolean
}

export interface GitGraphCommit {
  hash: string
  abbreviatedHash: string
  /** Parent commit hashes, in Git's order (first parent first). Empty for a root commit. */
  parents: string[]
  refs: GitGraphRef[]
  author: string
  date: string
  /** First line of the commit message. */
  message: string
}

export interface GitBranchGraph {
  projectId: string
  commits: GitGraphCommit[]
}

export interface GitProjectState {
  projectId: string
  isGitRepo: boolean
  currentBranch: string | null
  lastCommit: GitCommit | null
  workingTreeStatus: {
    modified: number
    untracked: number
    staged: number
    conflicted: number
  }
  recentCommits: GitCommit[]
  remoteUrl: string | null
}

/**
 * What Nexus holds for one project, gathered before removing it. Read-only:
 * building this deletes nothing and writes nothing.
 */
export interface ProjectRemovalInventory {
  projectId: string
  projectName: string
  /** The linked folder, or null for a project with none. */
  projectPath: string | null
  /** Per-table row counts, only for tables that actually hold rows. */
  rowCounts: { table: string; rows: number }[]
  totalRows: number
  /** Nexus's per-project harness directory, or null when it was never created. */
  harnessDir: string | null
  aiDirectories: string[]
  /** The project's Library files (`<dataDir>/library/<projectId>`), or null when there are none. */
  libraryDir: string | null
  /** Library items (rows in `library_items`, archived ones included). */
  libraryItemCount: number
  libraryFileCount: number
  libraryBytes: number
  /** Nexus's private control repository, holding every agent commit. */
  controlPath: string | null
  /** Commits Nexus holds that the project checkout does not. */
  unexportedCommits: number
  sessionBranches: string[]
  /**
   * Sessions Nexus still has open. `running` distinguishes an agent whose
   * process is alive right now from a record left behind by an app that
   * closed while the session was open - the second is a stale row, not work
   * in progress, and only the first is a reason to refuse removal.
   */
  openSessions: { id: string; title: string; lastSeenAt: string | null; running: boolean }[]
  runningSessions: number
  staleSessions: number
  reviewSessions: number
  /**
   * Where an archive would be written, inside the project's own folder; null
   * for a project with no folder, whose archive goes where the human chooses.
   */
  archiveRoot: string | null
}

/** Result of writing the project's Nexus-held records into its own folder. */
export interface ProjectRemovalArchive {
  archivePath: string
  files: { name: string; rows: number; bytes: number }[]
  /** Library files copied into `<archivePath>/library/`. */
  libraryFileCount: number
}

/** What a completed purge actually deleted. */
export interface ProjectRemovalPurge {
  deletedRows: { table: string; rows: number }[]
  removedPaths: string[]
  /** Directories Nexus could not delete; the removal completed regardless. */
  failedPaths: { path: string; reason: string }[]
  retainedBranches: string[]
  /** Whether the project's Library folder was deleted. */
  libraryDirRemoved: boolean
}
