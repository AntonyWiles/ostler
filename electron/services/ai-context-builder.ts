import type {
  WatchedProject,
  GitProjectState,
  HarnessProjectState,
  EventStats
} from '@shared/nexus-api'

export interface AIProjectContext {
  name: string
  path: string
  currentBranch: string | null
  recentCommitCount: number
  recentFileChanges: number
  activeAgentSessions: number
  pendingTasks: number
  healthStatus: 'healthy' | 'warning' | 'error' | 'unknown'
  lastActivity: string | null
}

export interface AIContext {
  projects: AIProjectContext[]
  recentEventsSummary: string
  timestamp: string
}

export class AIContextBuilder {
  private cachedContext: AIContext | null = null
  private lastBuildTime = 0

  buildContext(
    projects: WatchedProject[],
    gitStates: Map<string, GitProjectState>,
    harnessStates: Map<string, HarnessProjectState>,
    _eventStats: Map<string, EventStats>
  ): AIContext {
    const now = Date.now()
    if (this.cachedContext && now - this.lastBuildTime < 30000) {
      return this.cachedContext
    }

    const projectContexts: AIProjectContext[] = projects.map((p) => {
      const git = gitStates.get(p.id)
      const harness = harnessStates.get(p.id)

      let healthStatus: AIProjectContext['healthStatus'] = 'unknown'
      if (git) {
        if (git.workingTreeStatus.conflicted > 0) {
          healthStatus = 'error'
        } else if (git.isGitRepo) {
          healthStatus = 'healthy'
        }
      }

      if (harness?.automation?.lastReportHealth === 'error') {
        healthStatus = 'error'
      } else if (harness?.automation?.lastReportHealth === 'warning' && healthStatus !== 'error') {
        healthStatus = 'warning'
      }

      const activeAgentSessions = harness?.activeSessions ? harness.activeSessions.length : 0
      const pendingTasks = harness?.taskQueue
        ? harness.taskQueue.filter((t) => t.status === 'pending').length
        : 0

      const uncommittedChanges = git
        ? git.workingTreeStatus.modified +
          git.workingTreeStatus.untracked +
          git.workingTreeStatus.staged
        : 0

      return {
        name: p.name,
        path: p.path,
        currentBranch: git?.currentBranch || null,
        recentCommitCount: git?.recentCommits.length || 0,
        recentFileChanges: uncommittedChanges,
        activeAgentSessions,
        pendingTasks,
        healthStatus,
        lastActivity: p.lastActivity ? new Date(p.lastActivity).toISOString() : null
      }
    })

    this.cachedContext = {
      projects: projectContexts,
      recentEventsSummary: `Monitoring ${projects.length} project(s).`,
      timestamp: new Date().toISOString()
    }
    this.lastBuildTime = now

    return this.cachedContext
  }

  buildSystemPrompt(context: AIContext, userSystemPrompt: string): string {
    const projectsTable = context.projects
      .map(
        (p) =>
          `- ${p.name} (branch: ${p.currentBranch || 'none'}): ${p.activeAgentSessions} active session(s), ${p.recentFileChanges} uncommitted change(s). Health: ${p.healthStatus}`
      )
      .join('\n')

    return `${userSystemPrompt}\n\n## Current Monitored Projects\n${projectsTable}\n\nSummary: ${context.recentEventsSummary}\nTimestamp: ${context.timestamp}`
  }
}
