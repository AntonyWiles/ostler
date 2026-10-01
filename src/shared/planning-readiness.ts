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
  /**
   * Commits of merged agent work in Nexus's control branch that the user's
   * checked-out branch does not have. Null when unknown (no control repository
   * yet, or the caller cannot read Git).
   */
  unexportedCommits?: number | null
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
  const unexported = evidence.unexportedCommits ?? 0
  // Every other check here asks "is anything in the way?", so on their own they
  // passed a milestone whose work had not started exactly as they passed one
  // whose work was finished. This is the check that says how far along it is.
  const open = evidence.items.filter((item) => item.status !== 'done')
  const checks: PlanningReadinessCheck[] = [
    check(
      'linked-work',
      'Linked work done',
      evidence.items.length === 0 ? 'warning' : open.length ? 'fail' : 'pass',
      evidence.items.length === 0
        ? 'No work is linked to this milestone.'
        : open.length
          ? `${evidence.items.length - open.length} of ${evidence.items.length} linked item(s) are done.`
          : `All ${evidence.items.length} linked item(s) are done.`,
      open.map((item) => item.id)
    ),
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
    // Agents' work is merged into Nexus's private control branch, not into the
    // user's checkout. "Your working tree is clean" said nothing about whether
    // the user actually had the milestone's work, and passed while they had
    // none of it.
    check(
      'git-state',
      'Git state',
      gitProblem ? 'fail' : unexported > 0 ? 'warning' : 'pass',
      gitProblem
        ? `Your checkout is ${evidence.gitConflicted ? 'conflicted' : 'dirty'}.`
        : unexported > 0
          ? `${unexported} commit(s) of merged agent work are in Nexus but not in your checkout. Export them to get the work.`
          : evidence.unexportedCommits === 0
            ? 'Your checkout is clean and has all merged agent work.'
            : 'Your checkout is clean and conflict-free.'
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
  return {
    milestoneId,
    generatedAt: now,
    verdict: checks.some((item) => item.state === 'fail')
      ? 'not-ready'
      : checks.some((item) => item.state === 'warning')
        ? 'attention'
        : 'ready',
    signOffs,
    checks
  }
}
