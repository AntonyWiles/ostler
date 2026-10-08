import type {
  BurnUpPoint,
  CumulativeFlowPoint,
  CycleTimeBucket,
  EstimateUnit,
  MilestoneBurnUp,
  MilestoneForecast,
  MilestoneRisk,
  PlanningMilestone,
  PlanningStatusTransition,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  ProjectReport,
  ReportAtRisk,
  ReportKeyNumbers,
  ReportRange,
  ReportTaskRef,
  ThroughputWeek,
  WorkloadRow
} from '@shared/nexus-api'
import { TASK_STATUSES } from '@shared/task-labels'
import { dependencyConflicts } from '@shared/planning/timeline'
import { throughputWeekStart } from '@shared/planning/stats'
import { lastEntryInto, metricsForItem, percentile } from './planning-metrics'

/*
 * The project dashboard's numbers (P6.2), from the same per-task metrics the
 * rest of Nexus uses (planning-metrics.ts). Pure: the caller passes the
 * project's kept tasks (live and archived, never the recycle bin) with the
 * statuses the app shows, their status history and the clock, so the
 * Overview and `GET /reports` get the same answer from the same input.
 *
 * Truth over tidiness: days before a task existed are not plotted as zeros,
 * missing estimates switch the burn-up to counts and say so, and a forecast
 * without enough history says that instead of an infinite date.
 */

const DAY = 86_400_000
const BLOCKED_TOO_LONG_MS = 3 * DAY
const FORECAST_WEEKS = 4
/** A forecast needs at least this much project history. */
const FORECAST_MIN_HISTORY_MS = 14 * DAY
/** A milestone's life is drawn over at most this many days. */
const MAX_RANGE_DAYS = 730

const CYCLE_BUCKETS: ReadonlyArray<Pick<CycleTimeBucket, 'label' | 'minDays' | 'maxDays'>> = [
  { label: 'Under a day', minDays: 0, maxDays: 0 },
  { label: '1–2 days', minDays: 1, maxDays: 2 },
  { label: '3–5 days', minDays: 3, maxDays: 5 },
  { label: '6–10 days', minDays: 6, maxDays: 10 },
  { label: '11–20 days', minDays: 11, maxDays: 20 },
  { label: 'Over 20 days', minDays: 21, maxDays: null }
]

export interface ReportInput {
  projectId: string
  range: ReportRange
  /** Live and archived tasks, each with the status the app shows. */
  items: PlanningWorkItem[]
  history: PlanningStatusTransition[]
  milestones: PlanningMilestone[]
  people: ReadonlyArray<{ id: string; name: string }>
  estimateUnit: EstimateUnit
  now: number
}

/** `YYYY-MM-DD` in local time. */
export function localIsoDate(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseLocal(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function addLocalDays(iso: string, days: number): string {
  const date = parseLocal(iso)
  date.setDate(date.getDate() + days)
  return localIsoDate(date.getTime())
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseLocal(toIso).getTime() - parseLocal(fromIso).getTime()) / DAY)
}

const plural = (count: number, word: string, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`

/** A duration in plain words: "under a day", "1 day", "4 days". */
function durationWords(ms: number): string {
  const days = Math.round(ms / DAY)
  return days < 1 ? 'under a day' : plural(days, 'day')
}

const roundOne = (value: number) => Math.round(value * 10) / 10

/** Reads a range, or throws with a message a reader can act on. */
export function parseReportRange(value: unknown): ReportRange {
  if (value === undefined || value === null || value === '') return '30d'
  if (value === '30d' || value === '90d') return value
  if (typeof value === 'string' && value.startsWith('milestone:') && value.length > 10)
    return value as ReportRange
  throw new Error('Range must be 30d, 90d or milestone:<milestoneId>')
}

interface Window {
  from: string
  to: string
  label: string
  /** For sentences: "in the last 30 days". */
  phrase: string
  milestone: PlanningMilestone | null
}

function resolveWindow(input: ReportInput, today: string): Window {
  if (input.range === '30d' || input.range === '90d') {
    const days = input.range === '30d' ? 30 : 90
    return {
      from: addLocalDays(today, -(days - 1)),
      to: today,
      label: `Last ${days} days`,
      phrase: `in the last ${days} days`,
      milestone: null
    }
  }
  const milestoneId = input.range.slice('milestone:'.length)
  const milestone = input.milestones.find((candidate) => candidate.id === milestoneId)
  if (!milestone) throw new Error('That milestone is not in this project')
  const starts = [
    milestone.createdAt,
    ...input.items.filter((item) => item.milestoneId === milestoneId).map((item) => item.createdAt)
  ]
  let from = localIsoDate(Math.min(...starts))
  if (daysBetween(from, today) >= MAX_RANGE_DAYS) from = addLocalDays(today, -(MAX_RANGE_DAYS - 1))
  if (from > today) from = today
  return {
    from,
    to: today,
    label: `Milestone: ${milestone.name}`,
    phrase: 'since the milestone started',
    milestone
  }
}

const STATUS_INDEX = new Map(TASK_STATUSES.map((status, index) => [status, index]))
const NOT_YET = -1

/**
 * Each task's status index at the end of each day (-1 before it existed).
 * One pass per task over its sorted history, so 90 days of 5,000 tasks stays
 * well inside the 200 ms budget. The last day, today, is the status the app
 * shows now.
 */
function statusesByDay(
  items: PlanningWorkItem[],
  historyByItem: Map<string, PlanningStatusTransition[]>,
  dayEnds: number[],
  now: number
): Int8Array[] {
  return items.map((item) => {
    const statuses = new Int8Array(dayEnds.length).fill(NOT_YET)
    const events = historyByItem.get(item.id) ?? []
    const initial = events.length > 0 ? (events[0].from ?? events[0].to) : item.status
    let pointer = 0
    let current: PlanningWorkItemStatus = initial
    for (let day = 0; day < dayEnds.length; day += 1) {
      const end = dayEnds[day]
      if (end <= item.createdAt) continue
      if (end > now) {
        statuses[day] = STATUS_INDEX.get(item.status) ?? NOT_YET
        continue
      }
      while (pointer < events.length && events[pointer].at < end) {
        current = events[pointer].to
        pointer += 1
      }
      statuses[day] = STATUS_INDEX.get(current) ?? NOT_YET
    }
    return statuses
  })
}

const DONE_INDEX = STATUS_INDEX.get('done')!

function taskRef(item: PlanningWorkItem): ReportTaskRef {
  return {
    id: item.id,
    title: item.title,
    status: item.status,
    targetDate: item.targetDate,
    assigneeId: item.assigneeId
  }
}

/** Builds one project's report for one range. */
export function buildProjectReport(input: ReportInput): ProjectReport {
  const { now } = input
  const today = localIsoDate(now)
  const window = resolveWindow(input, today)
  const items = window.milestone
    ? input.items.filter((item) => item.milestoneId === window.milestone!.id)
    : input.items
  const live = items.filter((item) => !item.archivedAt)
  const open = live.filter((item) => item.status !== 'done')

  const historyByItem = new Map<string, PlanningStatusTransition[]>()
  for (const event of input.history) {
    const list = historyByItem.get(event.workItemId)
    if (list) list.push(event)
    else historyByItem.set(event.workItemId, [event])
  }
  for (const list of historyByItem.values()) list.sort((a, b) => a.at - b.at)

  const metrics = new Map(
    items.map((item) => [item.id, metricsForItem(item, historyByItem.get(item.id) ?? [], now)])
  )
  const windowStart = parseLocal(window.from).getTime()
  const finishedInRange = items.filter((item) => {
    const completedAt = metrics.get(item.id)?.completedAt ?? null
    return completedAt !== null && completedAt >= windowStart && completedAt <= now
  })

  // Days: from the window's start, or the first task's day if later, to today.
  const firstCreated = items.length ? Math.min(...items.map((item) => item.createdAt)) : null
  const firstDay =
    firstCreated === null
      ? today
      : localIsoDate(Math.max(windowStart, firstCreated)) > today
        ? today
        : localIsoDate(Math.max(windowStart, firstCreated))
  const dates: string[] = []
  for (let date = firstDay; date <= today; date = addLocalDays(date, 1)) dates.push(date)
  const dayEnds = dates.map((date) => parseLocal(addLocalDays(date, 1)).getTime())
  const byDay = statusesByDay(items, historyByItem, dayEnds, now)
  const dayIndexOf = new Map(items.map((item, index) => [item.id, index]))

  const keyNumbers = buildKeyNumbers(open, finishedInRange, metrics, today)
  const cumulativeFlow = buildCumulativeFlow(items, byDay, dates, window, firstCreated)
  const burnUp = buildBurnUps(input, window, items, byDay, dayIndexOf, dates, input.estimateUnit)
  const throughput = buildThroughput(items, metrics, window, windowStart, firstCreated, now)
  const cycleTime = buildCycleTime(finishedInRange, metrics, window)
  const workload = buildWorkload(open, input.people, today)
  const atRisk = buildAtRisk(input, live, open, items, metrics, historyByItem, today, now)

  return {
    projectId: input.projectId,
    range: input.range,
    rangeLabel: window.label,
    from: window.from,
    to: window.to,
    generatedAt: now,
    estimateUnit: input.estimateUnit,
    keyNumbers,
    burnUp,
    cumulativeFlow,
    throughput,
    cycleTime,
    workload,
    atRisk
  }
}

function buildKeyNumbers(
  open: PlanningWorkItem[],
  finished: PlanningWorkItem[],
  metrics: Map<string, ReturnType<typeof metricsForItem>>,
  today: string
): ReportKeyNumbers {
  const weekAhead = addLocalDays(today, 7)
  const cycles = finished
    .map((item) => metrics.get(item.id)?.cycleTimeMs ?? null)
    .filter((value): value is number => value !== null)
  const leads = finished
    .map((item) => metrics.get(item.id)?.leadTimeMs ?? null)
    .filter((value): value is number => value !== null)
  return {
    open: open.length,
    doneInRange: finished.length,
    overdueNow: open.filter((item) => item.targetDate !== null && item.targetDate < today).length,
    dueNext7Days: open.filter(
      (item) => item.targetDate !== null && item.targetDate >= today && item.targetDate <= weekAhead
    ).length,
    cycleTimeMedianMs: percentile(cycles, 0.5),
    cycleTimeP85Ms: percentile(cycles, 0.85),
    cycleTimeSampleSize: cycles.length,
    leadTimeMedianMs: percentile(leads, 0.5),
    leadTimeSampleSize: leads.length
  }
}

function buildCumulativeFlow(
  items: PlanningWorkItem[],
  byDay: Int8Array[],
  dates: string[],
  window: Window,
  firstCreated: number | null
): ProjectReport['cumulativeFlow'] {
  if (items.length === 0 || firstCreated === null)
    return { points: [], summary: 'There are no tasks yet, so there is no flow to show.' }
  const points: CumulativeFlowPoint[] = dates.map((date, day) => {
    const counts = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0])) as Record<
      PlanningWorkItemStatus,
      number
    >
    for (const statuses of byDay) {
      const index = statuses[day]
      if (index !== NOT_YET) counts[TASK_STATUSES[index]] += 1
    }
    return { date, counts }
  })
  const inProgress = (point: CumulativeFlowPoint) =>
    point.counts.active + point.counts.blocked + point.counts.review
  const first = points[0]
  const last = points[points.length - 1]
  const lateStart = first.date > window.from
  let summary: string
  if (points.length < 2) {
    summary = `History starts today: ${plural(last.counts.done, 'task')} done and ${inProgress(last)} in progress.`
  } else {
    const doneRise = last.counts.done - first.counts.done
    const wipNow = inProgress(last)
    const wipThen = inProgress(first)
    const wip =
      wipNow === wipThen
        ? `Work in progress held at ${plural(wipNow, 'task')}`
        : `Work in progress went from ${wipThen} to ${plural(wipNow, 'task')}`
    summary = `${wip} ${lateStart ? `since the first task on ${first.date}` : window.phrase}, while done rose by ${doneRise}.`
  }
  return { points, summary }
}

function buildBurnUps(
  input: ReportInput,
  window: Window,
  items: PlanningWorkItem[],
  byDay: Int8Array[],
  dayIndexOf: Map<string, number>,
  dates: string[],
  unit: EstimateUnit
): MilestoneBurnUp[] {
  const milestones = window.milestone
    ? [window.milestone]
    : input.milestones.filter((milestone) => milestone.status !== 'archived')
  const result: MilestoneBurnUp[] = []
  for (const milestone of milestones) {
    const tasks = items.filter((item) => item.milestoneId === milestone.id)
    if (tasks.length === 0) continue
    const missingEstimates = tasks.filter((item) => item.estimate === null).length
    const estimated = missingEstimates === 0
    const firstTask = Math.min(...tasks.map((item) => item.createdAt))
    const points: BurnUpPoint[] = []
    dates.forEach((date, day) => {
      let scopeCount = 0
      let doneCount = 0
      let scopeEstimate = 0
      let doneEstimate = 0
      for (const task of tasks) {
        const status = byDay[dayIndexOf.get(task.id)!][day]
        if (status === NOT_YET) continue
        scopeCount += 1
        scopeEstimate += task.estimate ?? 0
        if (status === DONE_INDEX) {
          doneCount += 1
          doneEstimate += task.estimate ?? 0
        }
      }
      // Days before the milestone's first task are not zeros, they are nothing.
      if (scopeCount === 0 && localIsoDate(firstTask) > date) return
      points.push({
        date,
        scopeCount,
        doneCount,
        scopeEstimate: estimated ? scopeEstimate : null,
        doneEstimate: estimated ? doneEstimate : null
      })
    })
    const unitWord = unit === 'hours' ? 'hour' : 'point'
    result.push({
      milestoneId: milestone.id,
      name: milestone.name,
      targetDate: milestone.targetDate,
      missingEstimates,
      defaultMeasure: estimated ? 'estimate' : 'count',
      points,
      summary:
        burnUpSentence(points, window, (point) => [point.scopeCount, point.doneCount], 'task') +
        (missingEstimates > 0
          ? ` Shown in tasks because ${plural(missingEstimates, 'task has', 'tasks have')} no estimate.`
          : ''),
      estimateSummary: estimated
        ? burnUpSentence(
            points,
            window,
            (point) => [point.scopeEstimate ?? 0, point.doneEstimate ?? 0],
            unitWord
          )
        : null
    })
  }
  return result.sort((a, b) =>
    (a.targetDate ?? '9999-12-31').localeCompare(b.targetDate ?? '9999-12-31')
  )
}

/** "Done is rising slower than scope: 12 tasks added in the last 30 days, 7 finished." */
function burnUpSentence(
  points: BurnUpPoint[],
  window: Window,
  read: (point: BurnUpPoint) => [scope: number, done: number],
  word: string
): string {
  if (points.length === 0) return 'This milestone has no tasks yet.'
  const [firstScope, firstDone] = read(points[0])
  const [scope, done] = read(points[points.length - 1])
  const remaining = roundOne(scope - done)
  const added = roundOne(scope - firstScope)
  const finished = roundOne(done - firstDone)
  if (scope === 0) return `This milestone has no ${word}s yet.`
  if (remaining === 0) return `All ${plural(scope, word)} are done.`
  if (added > finished)
    return `Done is rising slower than scope: ${plural(added, word)} added ${window.phrase}, ${finished} finished.`
  if (finished > 0)
    return `Done is keeping up with scope: ${finished} finished and ${added} added ${window.phrase}, ${remaining} left.`
  return `Nothing was finished ${window.phrase}: ${plural(remaining, word)} left.`
}

function buildThroughput(
  items: PlanningWorkItem[],
  metrics: Map<string, ReturnType<typeof metricsForItem>>,
  window: Window,
  windowStart: number,
  firstCreated: number | null,
  now: number
): ProjectReport['throughput'] {
  const completions = items
    .map((item) => metrics.get(item.id)?.completedAt ?? null)
    .filter((value): value is number => value !== null)
  if (completions.length === 0 || firstCreated === null)
    return {
      weeks: [],
      summary: 'Nothing has been finished yet, so there is no throughput to show.'
    }
  // Weeks as the project metrics count them (Sunday, UTC), from the first
  // week anything existed in range. Weeks before that are not zeros.
  const counts = new Map<number, number>()
  for (const at of completions)
    if (at >= windowStart && at <= now) {
      const week = throughputWeekStart(at)
      counts.set(week, (counts.get(week) ?? 0) + 1)
    }
  const weeks: ThroughputWeek[] = []
  for (
    let week = throughputWeekStart(Math.max(windowStart, firstCreated));
    week <= throughputWeekStart(now);
    week += 7 * DAY
  )
    weeks.push({
      weekStart: new Date(week).toISOString().slice(0, 10),
      count: counts.get(week) ?? 0
    })
  const total = weeks.reduce((sum, week) => sum + week.count, 0)
  const summary =
    total === 0
      ? `Nothing was finished ${window.phrase}.`
      : `${plural(total, 'task')} finished ${window.phrase}, about ${roundOne(total / weeks.length)} a week.`
  return { weeks, summary }
}

function buildCycleTime(
  finished: PlanningWorkItem[],
  metrics: Map<string, ReturnType<typeof metricsForItem>>,
  window: Window
): ProjectReport['cycleTime'] {
  const cycles = finished
    .map((item) => metrics.get(item.id)?.cycleTimeMs ?? null)
    .filter((value): value is number => value !== null)
  const buckets: CycleTimeBucket[] = CYCLE_BUCKETS.map((bucket) => ({ ...bucket, count: 0 }))
  for (const ms of cycles) {
    const days = Math.floor(ms / DAY)
    const bucket = buckets.find(
      (candidate) =>
        days >= candidate.minDays && (candidate.maxDays === null || days <= candidate.maxDays)
    )
    if (bucket) bucket.count += 1
  }
  const unstarted = finished.length - cycles.length
  if (cycles.length === 0)
    return {
      buckets,
      sampleSize: 0,
      summary:
        finished.length === 0
          ? `No task was finished ${window.phrase}, so there is no cycle time to show.`
          : `${plural(finished.length, 'task was', 'tasks were')} finished ${window.phrase} without ever being started, so there is no cycle time to show.`
    }
  const median = percentile(cycles, 0.5)!
  const p85 = percentile(cycles, 0.85)!
  const skipped =
    unstarted > 0
      ? ` ${plural(unstarted, 'task')} went to done without being started and are left out.`
      : ''
  return {
    buckets,
    sampleSize: cycles.length,
    summary:
      cycles.length === 1
        ? `One task was finished ${window.phrase}, ${durationWords(median)} from start to done.${skipped}`
        : `Half of the ${cycles.length} tasks finished ${window.phrase} took ${durationWords(median)} or less from start to done; 85% took ${durationWords(p85)} or less.${skipped}`
  }
}

function buildWorkload(
  open: PlanningWorkItem[],
  people: ReportInput['people'],
  today: string
): ProjectReport['workload'] {
  const names = new Map(people.map((person) => [person.id, person.name]))
  const rows = new Map<string | null, WorkloadRow>()
  for (const item of open) {
    const key = item.assigneeId
    let row = rows.get(key)
    if (!row) {
      row = {
        personId: key,
        name: key === null ? 'Unassigned' : (names.get(key) ?? 'Unknown person'),
        openCount: 0,
        estimateSum: 0,
        unestimatedCount: 0,
        overdueCount: 0
      }
      rows.set(key, row)
    }
    row.openCount += 1
    if (item.estimate === null) row.unestimatedCount += 1
    else row.estimateSum = roundOne(row.estimateSum + item.estimate)
    if (item.targetDate !== null && item.targetDate < today) row.overdueCount += 1
  }
  const sorted = [...rows.values()].sort((a, b) =>
    a.personId === null
      ? 1
      : b.personId === null
        ? -1
        : b.openCount - a.openCount || a.name.localeCompare(b.name)
  )
  if (open.length === 0) return { rows: sorted, summary: 'There is no open work to share out.' }
  const unassigned = rows.get(null)?.openCount ?? 0
  const top = sorted.find((row) => row.personId !== null)
  if (!top)
    return { rows: sorted, summary: `All ${plural(open.length, 'open task')} are unassigned.` }
  const overdue = top.overdueCount > 0 ? `, ${top.overdueCount} overdue` : ''
  const nobody =
    unassigned > 0
      ? ` ${plural(unassigned, 'open task has', 'open tasks have')} nobody assigned.`
      : ''
  return {
    rows: sorted,
    summary: `${top.name} has the most open work: ${plural(top.openCount, 'task')}${overdue}.${nobody}`
  }
}

/**
 * The recent pace: tasks finished in each of the last four 7-day stretches.
 * Too little project history, or nothing finished at all, is no pace.
 */
function recentWeeks(
  items: PlanningWorkItem[],
  metrics: Map<string, ReturnType<typeof metricsForItem>>,
  now: number
): number[] | string {
  const firstCreated = items.length ? Math.min(...items.map((item) => item.createdAt)) : now
  if (now - firstCreated < FORECAST_MIN_HISTORY_MS)
    return 'The project has less than two weeks of history, which is not enough to forecast.'
  const weeks = new Array<number>(FORECAST_WEEKS).fill(0)
  for (const item of items) {
    const at = metrics.get(item.id)?.completedAt ?? null
    if (at === null || at > now) continue
    const index = Math.floor((now - at) / (7 * DAY))
    if (index < FORECAST_WEEKS) weeks[index] += 1
  }
  if (weeks.every((count) => count === 0))
    return 'Nothing was finished in the last 4 weeks, which is not enough history to forecast.'
  return weeks
}

/** When `remaining` tasks would be done at the recent pace, as a range. */
export function forecastFinish(remaining: number, weeks: number[] | string): MilestoneForecast {
  if (typeof weeks === 'string') return { kind: 'not-enough-history', reason: weeks }
  const fastest = Math.max(...weeks)
  const slowest = Math.min(...weeks)
  const weeklyRate = weeks.reduce((sum, count) => sum + count, 0) / weeks.length
  if (fastest === 0)
    return {
      kind: 'not-enough-history',
      reason: 'Nothing was finished in the last 4 weeks, which is not enough history to forecast.'
    }
  return {
    kind: 'range',
    minDays: Math.ceil((remaining / fastest) * 7),
    maxDays: slowest > 0 ? Math.ceil((remaining / slowest) * 7) : null,
    weeklyRate: roundOne(weeklyRate)
  }
}

function forecastWords(forecast: Extract<MilestoneForecast, { kind: 'range' }>): string {
  return forecast.maxDays === null
    ? `at least ${plural(forecast.minDays, 'day')}`
    : forecast.maxDays === forecast.minDays
      ? `about ${plural(forecast.minDays, 'day')}`
      : `${forecast.minDays} to ${forecast.maxDays} days`
}

function buildAtRisk(
  input: ReportInput,
  live: PlanningWorkItem[],
  open: PlanningWorkItem[],
  items: PlanningWorkItem[],
  metrics: Map<string, ReturnType<typeof metricsForItem>>,
  historyByItem: Map<string, PlanningStatusTransition[]>,
  today: string,
  now: number
): ReportAtRisk {
  const overdue = open
    .filter((item) => item.targetDate !== null && item.targetDate < today)
    .sort((a, b) => a.targetDate!.localeCompare(b.targetDate!))
    .map(taskRef)

  const blocked = open
    .filter((item) => item.status === 'blocked')
    .flatMap((item) => {
      const since = lastEntryInto(historyByItem.get(item.id) ?? [], 'blocked')
      return since !== null && now - since > BLOCKED_TOO_LONG_MS
        ? [{ ...taskRef(item), blockedSince: since }]
        : []
    })
    .sort((a, b) => a.blockedSince - b.blockedSince)

  const byId = new Map(live.map((item) => [item.id, item]))
  const conflicts = dependencyConflicts(live)
    .filter((conflict) => byId.get(conflict.taskId)?.status !== 'done')
    .map((conflict) => ({
      task: taskRef(byId.get(conflict.taskId)!),
      dependency: taskRef(byId.get(conflict.dependencyId)!),
      start: conflict.start,
      dependencyDue: conflict.dependencyDue
    }))

  const pace = recentWeeks(items, metrics, now)
  const lateMilestones: MilestoneRisk[] = []
  const unforecastMilestones: ReportAtRisk['unforecastMilestones'] = []
  const milestoneIds = new Set(items.map((item) => item.milestoneId))
  for (const milestone of input.milestones) {
    if (milestone.status === 'complete' || milestone.status === 'archived') continue
    if (!milestone.targetDate || !milestoneIds.has(milestone.id)) continue
    const remaining = open.filter((item) => item.milestoneId === milestone.id).length
    if (remaining === 0) continue
    const daysLeft = daysBetween(today, milestone.targetDate)
    const forecast = forecastFinish(remaining, pace)
    const left = plural(remaining, 'task')
    if (daysLeft < 0) {
      lateMilestones.push({
        milestoneId: milestone.id,
        name: milestone.name,
        targetDate: milestone.targetDate,
        remaining,
        daysLeft,
        forecast,
        reason: `Its date passed ${plural(-daysLeft, 'day')} ago with ${left} open.`
      })
      continue
    }
    if (forecast.kind === 'not-enough-history') {
      unforecastMilestones.push({
        milestoneId: milestone.id,
        name: milestone.name,
        reason: forecast.reason
      })
      continue
    }
    const expected = Math.ceil((remaining / forecast.weeklyRate) * 7)
    if (expected > daysLeft)
      lateMilestones.push({
        milestoneId: milestone.id,
        name: milestone.name,
        targetDate: milestone.targetDate,
        remaining,
        daysLeft,
        forecast,
        reason: `${left} left and ${plural(daysLeft, 'day')} to go; at the recent pace of about ${forecast.weeklyRate} a week it needs ${forecastWords(forecast)}.`
      })
  }

  const parts = [
    overdue.length && plural(overdue.length, 'overdue task'),
    blocked.length && `${plural(blocked.length, 'task')} blocked for more than 3 days`,
    conflicts.length && plural(conflicts.length, 'dependency conflict'),
    lateMilestones.length && `${plural(lateMilestones.length, 'milestone')} likely to be late`
  ].filter((part): part is string => typeof part === 'string')
  const listed =
    parts.length === 0
      ? 'Nothing is at risk: no overdue, long-blocked or conflicting tasks, and no dated milestone is behind pace.'
      : `At risk: ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`}.`
  const unforecast = unforecastMilestones.length
    ? ` ${plural(unforecastMilestones.length, 'milestone')} cannot be forecast yet: not enough history.`
    : ''
  return {
    overdue,
    blocked,
    conflicts,
    lateMilestones,
    unforecastMilestones,
    summary: listed + unforecast
  }
}
