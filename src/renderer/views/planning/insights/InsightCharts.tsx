import type { MilestoneBurnUp, ProjectReport } from '@shared/nexus-api'
import { TASK_STATUS_LABELS } from '@shared/task-labels'
import {
  BarChart,
  ChartFrame,
  LineChart,
  Select,
  StackedAreaChart,
  type DataTableColumn
} from '../../../ui'
import { FLOW_ORDER, shortDate, unitWord } from './report-format'

export type Measure = 'count' | 'estimate'

function column<Row>(
  id: string,
  header: string,
  read: (row: Row) => string | number,
  options: { width?: number; numeric?: boolean } = {}
): DataTableColumn<Row> {
  return {
    id,
    header,
    width: options.width ?? (options.numeric ? 110 : 160),
    align: options.numeric ? 'end' : undefined,
    cell: (row) => String(read(row))
  }
}
type BurnRow = { date: string; scope: number | null; done: number | null }

/** Scope against done for one milestone, in tasks or in estimates. */
export function BurnUpChart({
  burnUps,
  selectedId,
  onSelect,
  measure,
  unit,
  pickable
}: {
  burnUps: MilestoneBurnUp[]
  selectedId: string | null
  onSelect: (milestoneId: string) => void
  measure: Measure
  unit: ProjectReport['estimateUnit']
  pickable: boolean
}) {
  const burn = burnUps.find((candidate) => candidate.milestoneId === selectedId) ?? burnUps[0]
  const useEstimates = measure === 'estimate' && burn?.defaultMeasure === 'estimate'
  const units = useEstimates ? unitWord(unit) : 'tasks'
  const scope =
    burn?.points.map((point) => (useEstimates ? point.scopeEstimate : point.scopeCount)) ?? []
  const done =
    burn?.points.map((point) => (useEstimates ? point.doneEstimate : point.doneCount)) ?? []
  // Estimates only where every task has one; otherwise counts, and the
  // summary says why.
  const summary = !burn
    ? 'No milestone has tasks yet, so there is nothing to burn up.'
    : useEstimates
      ? (burn.estimateSummary ?? burn.summary)
      : burn.summary
  return (
    <ChartFrame
      title="Burn-up"
      summary={summary}
      empty={!burn ? 'Link tasks to a milestone to see its scope and progress here.' : undefined}
      legend={[
        { label: `Scope (${units})`, color: 2, dashed: true },
        { label: `Done (${units})`, color: 3 }
      ]}
      actions={
        pickable && burnUps.length > 1 ? (
          <Select
            label="Milestone"
            hideLabel
            size="sm"
            value={burn?.milestoneId ?? ''}
            onChange={(event) => onSelect(event.target.value)}
            options={burnUps.map((candidate) => ({
              value: candidate.milestoneId,
              label: candidate.name
            }))}
          />
        ) : undefined
      }
      table={{
        columns: [
          column<BurnRow>('date', 'Day', (row) => row.date, { width: 120 }),
          column<BurnRow>('scope', `Scope (${units})`, (row) => row.scope ?? '—', {
            numeric: true,
            width: 130
          }),
          column<BurnRow>('done', `Done (${units})`, (row) => row.done ?? '—', {
            numeric: true,
            width: 130
          })
        ],
        rows: (burn?.points ?? []).map((point, index) => ({
          id: point.date,
          label: point.date,
          row: { date: point.date, scope: scope[index], done: done[index] }
        }))
      }}
    >
      {burn && (
        <LineChart
          categories={burn.points.map((point) => point.date)}
          formatCategory={shortDate}
          series={[
            { id: 'scope', label: 'Scope', color: 2, values: scope, dashed: true },
            { id: 'done', label: 'Done', color: 3, values: done, area: true }
          ]}
        />
      )}
    </ChartFrame>
  )
}

type FlowRow = { date: string } & ProjectReport['cumulativeFlow']['points'][number]['counts']

export function CumulativeFlowChart({ report }: { report: ProjectReport }) {
  const { points, summary } = report.cumulativeFlow
  return (
    <ChartFrame
      title="Cumulative flow"
      summary={summary}
      empty={
        points.length === 0 ? 'Add tasks to see how work moves through each status.' : undefined
      }
      legend={[...FLOW_ORDER].reverse().map(({ status, color }) => ({
        label: TASK_STATUS_LABELS[status],
        color
      }))}
      table={{
        columns: [
          column<FlowRow>('date', 'Day', (row) => row.date, { width: 120 }),
          ...FLOW_ORDER.map(({ status }) =>
            column<FlowRow>(status, TASK_STATUS_LABELS[status], (row) => row[status], {
              numeric: true,
              width: 100
            })
          )
        ],
        rows: points.map((point) => ({
          id: point.date,
          label: point.date,
          row: { date: point.date, ...point.counts }
        }))
      }}
    >
      <StackedAreaChart
        categories={points.map((point) => point.date)}
        formatCategory={shortDate}
        series={FLOW_ORDER.map(({ status, color }) => ({
          id: status,
          label: TASK_STATUS_LABELS[status],
          color,
          values: points.map((point) => point.counts[status])
        }))}
      />
    </ChartFrame>
  )
}

export function ThroughputChart({ report }: { report: ProjectReport }) {
  const { weeks, summary } = report.throughput
  return (
    <ChartFrame
      title="Throughput"
      summary={summary}
      empty={
        weeks.length === 0 ? 'Finish a task to start counting tasks done per week.' : undefined
      }
      legend={[{ label: 'Tasks finished per week', color: 1 }]}
      table={{
        columns: [
          column<{ week: string; count: number }>('week', 'Week starting', (row) => row.week, {
            width: 140
          }),
          column<{ week: string; count: number }>('count', 'Finished', (row) => row.count, {
            numeric: true
          })
        ],
        rows: weeks.map((week) => ({
          id: week.weekStart,
          label: week.weekStart,
          row: { week: week.weekStart, count: week.count }
        }))
      }}
    >
      <BarChart
        categories={weeks.map((week) => week.weekStart)}
        formatCategory={shortDate}
        series={[
          { id: 'finished', label: 'Finished', color: 1, values: weeks.map((week) => week.count) }
        ]}
      />
    </ChartFrame>
  )
}

export function CycleTimeChart({ report }: { report: ProjectReport }) {
  const { buckets, sampleSize, summary } = report.cycleTime
  return (
    <ChartFrame
      title="Cycle time"
      summary={summary}
      empty={
        sampleSize === 0 ? 'Cycle time appears once tasks go from In progress to Done.' : undefined
      }
      legend={[{ label: 'Tasks by days from start to done', color: 5 }]}
      table={{
        columns: [
          column<{ label: string; count: number }>('bucket', 'Start to done', (row) => row.label),
          column<{ label: string; count: number }>('count', 'Tasks', (row) => row.count, {
            numeric: true
          })
        ],
        rows: buckets.map((bucket) => ({
          id: bucket.label,
          label: bucket.label,
          row: { label: bucket.label, count: bucket.count }
        }))
      }}
    >
      <BarChart
        categories={buckets.map((bucket) => bucket.label)}
        series={[
          { id: 'tasks', label: 'Tasks', color: 5, values: buckets.map((bucket) => bucket.count) }
        ]}
      />
    </ChartFrame>
  )
}

type WorkloadRowView = ProjectReport['workload']['rows'][number]

export function WorkloadChart({ report, measure }: { report: ProjectReport; measure: Measure }) {
  const { rows, summary } = report.workload
  const units = unitWord(report.estimateUnit)
  const missing = rows.reduce((sum, row) => sum + row.unestimatedCount, 0)
  const byEstimate = measure === 'estimate'
  const series = byEstimate
    ? [
        {
          id: 'estimate',
          label: `Open ${units}`,
          color: 1,
          values: rows.map((row) => row.estimateSum)
        }
      ]
    : [
        { id: 'open', label: 'Open tasks', color: 1, values: rows.map((row) => row.openCount) },
        { id: 'overdue', label: 'Overdue', color: 4, values: rows.map((row) => row.overdueCount) }
      ]
  return (
    <ChartFrame
      title="Workload"
      summary={
        byEstimate && missing > 0
          ? `${summary} The ${units} leave out ${missing} open ${missing === 1 ? 'task' : 'tasks'} with no estimate.`
          : summary
      }
      empty={rows.length === 0 ? 'No open tasks, so there is no workload to show.' : undefined}
      legend={series.map((item) => ({ label: item.label, color: item.color }))}
      table={{
        columns: [
          column<WorkloadRowView>('name', 'Person', (row) => row.name),
          column<WorkloadRowView>('open', 'Open tasks', (row) => row.openCount, { numeric: true }),
          column<WorkloadRowView>('estimate', `Open ${units}`, (row) => row.estimateSum, {
            numeric: true
          }),
          column<WorkloadRowView>(
            'unestimated',
            'Without estimate',
            (row) => row.unestimatedCount,
            {
              numeric: true,
              width: 140
            }
          ),
          column<WorkloadRowView>('overdue', 'Overdue', (row) => row.overdueCount, {
            numeric: true
          })
        ],
        rows: rows.map((row) => ({ id: row.personId ?? 'unassigned', label: row.name, row }))
      }}
    >
      <BarChart
        categories={rows.map((row) => row.personId ?? 'unassigned')}
        formatCategory={(id) =>
          rows.find((row) => (row.personId ?? 'unassigned') === id)?.name ?? id
        }
        series={series}
      />
    </ChartFrame>
  )
}
