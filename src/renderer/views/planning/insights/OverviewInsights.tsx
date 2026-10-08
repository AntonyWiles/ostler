import { useMemo, useState } from 'react'
import type { ProjectReport, ReportRange } from '@shared/nexus-api'
import { formatDays } from '@shared/planning/stats'
import type { PlanningWorkspace } from '../../../hooks/usePlanningWorkspace'
import { InlineAlert, Section, SegmentedControl, Select, Skeleton } from '../../../ui'
import { AtRiskList } from './AtRiskList'
import {
  BurnUpChart,
  CumulativeFlowChart,
  CycleTimeChart,
  ThroughputChart,
  WorkloadChart,
  type Measure
} from './InsightCharts'
import { useProjectReport } from './useProjectReport'
import { unitWord } from './report-format'
import './Insights.css'

/**
 * Overview's Insights (P6.2): the project dashboard for a range, from the
 * same report `GET /reports` returns. Key numbers, then burn-up, cumulative
 * flow, throughput, cycle time, workload and the at-risk list. Each chart
 * states its point in one sentence and can be read as a table.
 */
export function OverviewInsights({
  ws,
  onOpenMilestones
}: {
  ws: PlanningWorkspace
  onOpenMilestones: () => void
}) {
  const [range, setRange] = useState<ReportRange>('30d')
  const [measure, setMeasure] = useState<Measure>('estimate')
  const [burnMilestone, setBurnMilestone] = useState<string | null>(null)
  const revision = useMemo(() => [ws.workItems, ws.milestones], [ws.workItems, ws.milestones])
  const { report, error, loading } = useProjectReport(ws.projectId, range, revision)

  const milestones = ws.milestones.filter((milestone) => milestone.status !== 'archived')
  const rangeOptions = [
    { value: '30d', label: 'Last 30 days' },
    { value: '90d', label: 'Last 90 days' },
    ...milestones.map((milestone) => ({
      value: `milestone:${milestone.id}`,
      label: `Milestone: ${milestone.name}`
    }))
  ]
  const anyEstimates = report?.burnUp.some((burn) => burn.defaultMeasure === 'estimate') ?? false
  const units = report ? unitWord(report.estimateUnit) : 'points'

  const openTask = (taskId: string) => {
    const task = ws.workItems.find((item) => item.id === taskId)
    if (task) ws.openWorkItem(task)
  }

  return (
    <Section
      title="Insights"
      className="insights"
      description={report ? `${report.rangeLabel}: ${shortRange(report)}` : undefined}
      actions={
        <div className="insights__controls">
          <Select
            label="Range"
            hideLabel
            size="sm"
            value={range}
            onChange={(event) => {
              setRange(event.target.value as ReportRange)
              setBurnMilestone(null)
            }}
            options={rangeOptions}
          />
          <SegmentedControl<Measure>
            label="Measure work in"
            size="sm"
            value={measure}
            onChange={setMeasure}
            options={[
              { value: 'count', label: 'Tasks' },
              { value: 'estimate', label: `Estimates (${units})` }
            ]}
          />
        </div>
      }
    >
      {error && (
        <InlineAlert tone="danger" title="Insights could not be worked out">
          {error}
        </InlineAlert>
      )}
      {!report && loading && <Skeleton lines={4} />}
      {report && (
        <div className="insights__body" aria-busy={loading || undefined}>
          <KeyNumbers report={report} />
          {measure === 'estimate' && !anyEstimates && report.burnUp.length > 0 && (
            <p className="overview-muted">
              Burn-up shows task counts: no milestone has an estimate on every task.
            </p>
          )}
          <div className="insights__grid">
            <BurnUpChart
              burnUps={report.burnUp}
              selectedId={burnMilestone}
              onSelect={setBurnMilestone}
              measure={measure}
              unit={report.estimateUnit}
              pickable={!range.startsWith('milestone:')}
            />
            <CumulativeFlowChart report={report} />
            <ThroughputChart report={report} />
            <CycleTimeChart report={report} />
            <WorkloadChart report={report} measure={measure} />
            <AtRiskList
              atRisk={report.atRisk}
              now={report.generatedAt}
              onOpenTask={openTask}
              onOpenMilestones={onOpenMilestones}
            />
          </div>
        </div>
      )}
    </Section>
  )
}

function shortRange(report: ProjectReport): string {
  return report.from === report.to ? report.from : `${report.from} to ${report.to}`
}

function KeyNumbers({ report }: { report: ProjectReport }) {
  const numbers = report.keyNumbers
  const sample = (size: number, value: number | null) =>
    size === 0 || value === null ? '—' : formatDays(value)
  const tiles: Array<{ label: string; value: string; hint?: string; tone?: 'danger' }> = [
    { label: 'Open', value: String(numbers.open) },
    { label: 'Done in range', value: String(numbers.doneInRange) },
    {
      label: 'Overdue now',
      value: String(numbers.overdueNow),
      tone: numbers.overdueNow > 0 ? 'danger' : undefined
    },
    { label: 'Due in the next 7 days', value: String(numbers.dueNext7Days) },
    {
      label: 'Median cycle time',
      value: sample(numbers.cycleTimeSampleSize, numbers.cycleTimeMedianMs),
      hint:
        numbers.cycleTimeSampleSize === 0
          ? 'Nothing finished in range'
          : `From ${numbers.cycleTimeSampleSize} finished`
    },
    {
      label: '85% finish within',
      value: sample(numbers.cycleTimeSampleSize, numbers.cycleTimeP85Ms),
      hint: numbers.cycleTimeSampleSize === 0 ? 'Nothing finished in range' : 'Start to done'
    },
    {
      label: 'Median lead time',
      value: sample(numbers.leadTimeSampleSize, numbers.leadTimeMedianMs),
      hint: numbers.leadTimeSampleSize === 0 ? 'Nothing finished in range' : 'Added to done'
    }
  ]
  return (
    // The group's role sits on a wrapper: on the <dl> itself it would strip
    // the terms and values of their list (P9.2).
    <div role="group" aria-label="Key numbers">
      <dl className="insights__numbers">
        {tiles.map((tile) => (
          <div key={tile.label} className="insights__tile" data-tone={tile.tone}>
            <dt>{tile.label}</dt>
            <dd className="insights__value">{tile.value}</dd>
            {tile.hint && <dd className="insights__hint">{tile.hint}</dd>}
          </div>
        ))}
      </dl>
    </div>
  )
}
