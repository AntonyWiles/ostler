import { plural } from '@shared/plural'
import type {
  HarnessProjectState,
  PlanningAggregateMetrics,
  PlanningMilestone,
  PlanningReadinessReport,
  PlanningWorkItem
} from '@shared/nexus-api'

export interface PortfolioProjectInput {
  projectId: string
  projectName: string
  workItems: PlanningWorkItem[]
  milestones: PlanningMilestone[]
  metrics: PlanningAggregateMetrics
  readiness: PlanningReadinessReport[]
  harness: HarnessProjectState | null
  now?: number
}

export type PortfolioRiskCode = 'no-active-work' | 'overdue-milestones' | 'stale-review-backlog'

export interface PortfolioRiskFlag {
  code: PortfolioRiskCode
  label: string
  evidence: string
}

export interface PortfolioProjectSummary {
  projectId: string
  projectName: string
  metrics: PlanningAggregateMetrics
  /** Live tasks by state, from the work items themselves. */
  taskCount: number
  doneCount: number
  blockedCount: number
  activeSessions: number
  reviewSessions: number
  capacityUsed: number
  capacityMaximum: number
  risks: PortfolioRiskFlag[]
  readiness: { pass: number; warning: number; fail: number }
}

export interface PortfolioSummary {
  projects: PortfolioProjectSummary[]
  activeSessions: number
  capacityUsed: number
  capacityMaximum: number
  risks: number
}

export function derivePortfolioRisks(input: PortfolioProjectInput): PortfolioRiskFlag[] {
  const now = input.now ?? Date.now()
  const risks: PortfolioRiskFlag[] = []
  const active = input.workItems.some((item) => item.status === 'active' || item.status === 'ready')
  if (!active && input.workItems.some((item) => item.status !== 'done')) {
    risks.push({
      code: 'no-active-work',
      label: 'Nothing in progress',
      evidence: 'There are unfinished tasks, but none is Ready or In progress.'
    })
  }
  const overdue = input.milestones.filter(
    (milestone) =>
      milestone.targetDate !== null &&
      milestone.targetDate < new Date(now).toISOString().slice(0, 10) &&
      milestone.status !== 'complete' &&
      milestone.status !== 'archived'
  )
  if (overdue.length)
    risks.push({
      code: 'overdue-milestones',
      label: 'Overdue milestones',
      evidence: `${plural(overdue.length, 'milestone')} ${overdue.length === 1 ? 'is' : 'are'} past ${overdue.length === 1 ? 'its' : 'their'} due date.`
    })
  const staleReview = input.workItems.filter(
    (item) => item.status === 'review' && now - item.updatedAt >= 7 * 86_400_000
  )
  if (staleReview.length)
    risks.push({
      code: 'stale-review-backlog',
      label: 'Tasks waiting long for review',
      evidence: `${plural(staleReview.length, 'task')} in review ${staleReview.length === 1 ? 'has' : 'have'} been waiting at least seven days.`
    })
  return risks
}

export function aggregatePortfolio(inputs: PortfolioProjectInput[]): PortfolioSummary {
  const projects = inputs.map((input) => {
    const harness = input.harness
    const readiness = input.readiness.reduce(
      (counts, report) => {
        report.checks.forEach((check) => {
          counts[check.state] += 1
        })
        return counts
      },
      { pass: 0, warning: 0, fail: 0 }
    )
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      metrics: input.metrics,
      taskCount: input.workItems.length,
      doneCount: input.workItems.filter((item) => item.status === 'done').length,
      blockedCount: input.workItems.filter((item) => item.status === 'blocked').length,
      activeSessions: harness?.activeSessions.length ?? 0,
      reviewSessions: harness?.reviewSessions.length ?? 0,
      capacityUsed: harness?.workspaceCapacity.used ?? 0,
      capacityMaximum: harness?.workspaceCapacity.maximum ?? 0,
      risks: derivePortfolioRisks(input),
      readiness
    }
  })
  return {
    projects,
    activeSessions: projects.reduce((sum, project) => sum + project.activeSessions, 0),
    capacityUsed: projects.reduce((sum, project) => sum + project.capacityUsed, 0),
    capacityMaximum: projects.reduce((sum, project) => sum + project.capacityMaximum, 0),
    risks: projects.reduce((sum, project) => sum + project.risks.length, 0)
  }
}
