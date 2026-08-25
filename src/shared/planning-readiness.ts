import type {
  PlanningHumanSignOff,
  PlanningReadinessCheck,
  PlanningReadinessReport,
  PlanningWorkItem,
  PlanningWorkItemMetrics
} from './nexus-api'

export interface ReadinessEvidence {
  items: PlanningWorkItem[]
  metrics: Map<string, PlanningWorkItemMetrics>
  reviewCount: number
  pendingQuestionCount: number
  gitDirty: boolean
  gitConflicted: number
  signOffs?: PlanningHumanSignOff[]
}

const check = (
  id: PlanningReadinessCheck['id'],
  label: string,
  state: PlanningReadinessCheck['state'],
  detail: string,
  evidence: string[] = []
): PlanningReadinessCheck => ({ id, label, state, detail, evidence })

export function buildReadinessReport(
  milestoneId: string,
  evidence: ReadinessEvidence,
  now = Date.now()
): PlanningReadinessReport {
  const incomplete = evidence.items.filter((item) => item.acceptanceCriteria.length === 0)
  const blocked = evidence.items.filter((item) => item.status === 'blocked')
  const stale = evidence.items.filter(
    (item) => (evidence.metrics.get(item.id)?.queueAgeMs ?? 0) >= 7 * 86_400_000
  )
  const signOffs = evidence.signOffs ?? []
  const gitProblem = evidence.gitConflicted > 0 || evidence.gitDirty
  return {
    milestoneId,
    generatedAt: now,
    signOffs,
    checks: [
      check(
        'acceptance-criteria',
        'Acceptance criteria',
        incomplete.length ? 'fail' : 'pass',
        incomplete.length
          ? `${incomplete.length} linked item(s) have no acceptance criteria.`
          : 'Every linked item has acceptance criteria.',
        incomplete.map((item) => item.id)
      ),
      check(
        'blocked-or-stale',
        'Blocked or stale work',
        blocked.length || stale.length ? 'fail' : 'pass',
        blocked.length || stale.length
          ? `${blocked.length} blocked and ${stale.length} stale linked item(s).`
          : 'No linked item is blocked or stale.',
        [...blocked, ...stale].map((item) => item.id)
      ),
      check(
        'workspace-review',
        'Agent workspaces awaiting review',
        evidence.reviewCount ? 'warning' : 'pass',
        evidence.reviewCount
          ? `${evidence.reviewCount} workspace(s) await human review.`
          : 'No agent workspace awaits review.'
      ),
      check(
        'agent-questions',
        'Unresolved agent questions',
        evidence.pendingQuestionCount ? 'warning' : 'pass',
        evidence.pendingQuestionCount
          ? `${evidence.pendingQuestionCount} agent question(s) need an answer.`
          : 'No unresolved agent questions.'
      ),
      check(
        'git-state',
        'Git state',
        gitProblem ? 'fail' : 'pass',
        gitProblem
          ? `Project Git state is ${evidence.gitConflicted ? 'conflicted' : 'dirty'}.`
          : 'Project working tree is clean and conflict-free.'
      ),
      check(
        'human-sign-off',
        'Human sign-off',
        signOffs.every((item) => item.completed) ? 'pass' : 'warning',
        signOffs.every((item) => item.completed)
          ? 'All sign-off items are complete.'
          : 'One or more explicit human sign-off items remain.'
      )
    ]
  }
}
