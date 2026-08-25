import type {
  PlanningStatusTransition,
  PlanningWorkItem,
  PlanningWorkItemMetrics,
  PlanningAggregateMetrics,
  PlanningWorkItemStatus
} from '@shared/nexus-api'

// Cycle time begins when work first enters Ready or Active. Blocked and Review
// are downstream states and must not move the cycle-start boundary backward.
const ACTIVE_BOUNDARY: PlanningWorkItemStatus[] = ['ready', 'active']
const DAY = 86_400_000

/** Lead time is creation-to-first Done; cycle time is first Ready/Active-equivalent-to-Done. */
export function metricsForItem(
  item: PlanningWorkItem,
  history: PlanningStatusTransition[],
  now: number
): PlanningWorkItemMetrics {
  const ordered = history
    .filter((event) => event.workItemId === item.id)
    .sort((a, b) => a.at - b.at)
  const done = ordered.find((event) => event.to === 'done')
  const completedAt = done?.at ?? null
  const end = completedAt ?? now
  const firstActive = ordered.find((event) => ACTIVE_BOUNDARY.includes(event.to))
  let blockedTimeMs = 0
  ordered.forEach((event, index) => {
    if (event.to === 'blocked')
      blockedTimeMs += Math.max(0, (ordered[index + 1]?.at ?? end) - event.at)
  })
  return {
    leadTimeMs: completedAt === null ? null : Math.max(0, completedAt - item.createdAt),
    cycleTimeMs:
      completedAt === null || !firstActive ? null : Math.max(0, completedAt - firstActive.at),
    queueAgeMs: completedAt === null ? Math.max(0, now - item.createdAt) : 0,
    blockedTimeMs,
    completedAt
  }
}

/** Throughput counts items entering Done in weekly UTC buckets over the requested window. */
export function aggregateMetrics(
  items: PlanningWorkItem[],
  histories: PlanningStatusTransition[],
  now: number,
  windowDays = 30
): PlanningAggregateMetrics {
  const values = items.map((item) =>
    metricsForItem(
      item,
      histories.filter((event) => event.workItemId === item.id),
      now
    )
  )
  const completed = values.filter((value) => value.completedAt !== null)
  const average = (field: 'leadTimeMs' | 'cycleTimeMs') => {
    const numbers = completed
      .map((value) => value[field])
      .filter((value): value is number => value !== null)
    return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null
  }
  const cutoff = now - windowDays * DAY
  const buckets = new Map<number, number>()
  completed.forEach((value) => {
    if (value.completedAt === null || value.completedAt < cutoff) return
    const date = new Date(value.completedAt)
    const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
    const periodStart = day.getTime() - day.getUTCDay() * DAY
    buckets.set(periodStart, (buckets.get(periodStart) ?? 0) + 1)
  })
  return {
    itemCount: items.length,
    completedCount: completed.length,
    averageLeadTimeMs: average('leadTimeMs'),
    averageCycleTimeMs: average('cycleTimeMs'),
    averageQueueAgeMs: values.length
      ? values.reduce((sum, value) => sum + value.queueAgeMs, 0) / values.length
      : 0,
    totalBlockedTimeMs: values.reduce((sum, value) => sum + value.blockedTimeMs, 0),
    throughput: [...buckets.entries()]
      .sort(([a], [b]) => a - b)
      .map(([periodStart, count]) => ({ periodStart, count }))
  }
}
