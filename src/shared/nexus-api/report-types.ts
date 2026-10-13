import type { PlanningWorkItemStatus } from './planning-types'
import type { EstimateUnit } from './people-types'

// ─── Report Types (P6.2) ────────────────────────────────────────────────────

/**
 * Which stretch of time a report covers: the last 30 or 90 days, or one
 * milestone's life (from its creation, or its first task's, to today). A
 * milestone range also narrows every section to that milestone's tasks.
 */
export type ReportRange = '30d' | '90d' | `milestone:${string}`

/** A task a risk row names, enough to show it and open it. */
export interface ReportTaskRef {
  id: string
  title: string
  status: PlanningWorkItemStatus
  /** The due date, `YYYY-MM-DD`. */
  targetDate: string | null
  assigneeId: string | null
}

export interface ReportKeyNumbers {
  open: number
  doneInRange: number
  overdueNow: number
  dueNext7Days: number
  /** Null when nothing finished in range had a measurable cycle time. */
  cycleTimeMedianMs: number | null
  cycleTimeP85Ms: number | null
  /** How many finished tasks the cycle times are drawn from. */
  cycleTimeSampleSize: number
  leadTimeMedianMs: number | null
  leadTimeSampleSize: number
  /**
   * Seconds of time logged on entries that started in the range (R2.3), a
   * running timer counted up to now. Left out when the project has no time
   * entries at all.
   */
  timeLoggedSeconds?: number
}

export interface BurnUpPoint {
  /** `YYYY-MM-DD`, the end of that day. */
  date: string
  scopeCount: number
  doneCount: number
  /** Null unless every task in the milestone has an estimate. */
  scopeEstimate: number | null
  doneEstimate: number | null
}

export interface MilestoneBurnUp {
  milestoneId: string
  name: string
  targetDate: string | null
  /** The milestone's tasks without an estimate; estimates are drawn only at 0. */
  missingEstimates: number
  /** What the chart measures unless the reader switches: estimates when every task has one. */
  defaultMeasure: 'estimate' | 'count'
  points: BurnUpPoint[]
  /** The chart's point, in task counts. */
  summary: string
  /** The same in the project's estimate unit; null when estimates are incomplete. */
  estimateSummary: string | null
}

export interface CumulativeFlowPoint {
  date: string
  /** Tasks in each status at the end of the day. */
  counts: Record<PlanningWorkItemStatus, number>
}

export interface ThroughputWeek {
  /** The week's first day, `YYYY-MM-DD` (Sunday, as the project metrics count weeks). */
  weekStart: string
  count: number
}

export interface CycleTimeBucket {
  label: string
  /** Inclusive, in whole days. */
  minDays: number
  /** Inclusive; null for the open-ended last bucket. */
  maxDays: number | null
  count: number
}

export interface WorkloadRow {
  /** Null for unassigned work. */
  personId: string | null
  name: string
  openCount: number
  /** The sum of the estimates that exist. */
  estimateSum: number
  /** Open tasks with no estimate, which `estimateSum` leaves out. */
  unestimatedCount: number
  overdueCount: number
}

/**
 * When a milestone's remaining tasks would be done at the recent pace, as a
 * range of days from today: the fastest and the slowest of the last four
 * weeks. `maxDays` is null when the slowest week finished nothing. Too little
 * history gives no forecast at all rather than an infinite one.
 */
export type MilestoneForecast =
  | { kind: 'range'; minDays: number; maxDays: number | null; weeklyRate: number }
  | { kind: 'not-enough-history'; reason: string }

export interface MilestoneRisk {
  milestoneId: string
  name: string
  targetDate: string
  remaining: number
  /** Days from today to the target date; negative once it has passed. */
  daysLeft: number
  forecast: MilestoneForecast
  /** Why it is listed, in words. */
  reason: string
}

export interface ReportAtRisk {
  overdue: ReportTaskRef[]
  /** Blocked for more than three days, longest first. */
  blocked: Array<ReportTaskRef & { blockedSince: number }>
  conflicts: Array<{
    task: ReportTaskRef
    dependency: ReportTaskRef
    start: string
    dependencyDue: string
  }>
  /** Milestones the recent pace will not finish by their date, or already past it. */
  lateMilestones: MilestoneRisk[]
  /** Open, dated milestones that cannot be forecast yet. */
  unforecastMilestones: Array<{ milestoneId: string; name: string; reason: string }>
  summary: string
}

/** One project's dashboard: the same structure for the Overview and `GET /reports`. */
export interface ProjectReport {
  projectId: string
  range: ReportRange
  /** "Last 30 days", "Last 90 days" or "Milestone: <name>". */
  rangeLabel: string
  /** The first and last day covered, `YYYY-MM-DD`. */
  from: string
  to: string
  generatedAt: number
  estimateUnit: EstimateUnit
  keyNumbers: ReportKeyNumbers
  burnUp: MilestoneBurnUp[]
  cumulativeFlow: { points: CumulativeFlowPoint[]; summary: string }
  throughput: { weeks: ThroughputWeek[]; summary: string }
  cycleTime: { buckets: CycleTimeBucket[]; sampleSize: number; summary: string }
  workload: { rows: WorkloadRow[]; summary: string }
  atRisk: ReportAtRisk
  /**
   * The active iteration's burn-down (R6.1), whatever the range; absent when
   * no iteration is active.
   */
  iterationBurndown?: IterationBurndownReport | null
}

/** One day of an iteration's burn-down; the remaining values are null after today. */
export interface IterationBurndownPoint {
  date: string
  remainingCount: number | null
  remainingEstimate: number | null
  idealCount: number
  idealEstimate: number
}

/** The active iteration's remaining work per day against an ideal line (R6.1). */
export interface IterationBurndownReport {
  iterationId: string
  name: string
  startDate: string
  endDate: string
  goal: string
  points: IterationBurndownPoint[]
  /** `estimate` only when every task in the iteration has an estimate. */
  defaultMeasure: 'count' | 'estimate'
  /** In tasks. */
  summary: string
  /** In the project's estimate unit; null when a task has no estimate. */
  estimateSummary: string | null
}
