import { formatDays, overviewStats } from '@shared/planning/stats'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { toIsoDate } from '../../ui'

/**
 * The Overview's four numbers as tiles. The rest live in Insights below the
 * work lists (P6.2), which replaced the "More numbers" popover.
 */
export function OverviewStats({ ws }: { ws: PlanningWorkspace }) {
  const stats = overviewStats(ws.workItems, ws.projectMetrics, Date.now(), toIsoDate(new Date()))

  return (
    // The group's role sits on the wrapper: a role on the <dl> itself would
    // strip its terms and values of their list (P9.2).
    <div className="overview-stats" role="group" aria-label="Project numbers">
      <dl className="overview-stats__tiles">
        <StatTile label="Open" value={String(stats.open)} />
        <StatTile label="Done this week" value={String(stats.doneThisWeek)} />
        <StatTile
          label="Overdue"
          value={String(stats.overdue)}
          tone={stats.overdue > 0 ? 'danger' : undefined}
        />
        <StatTile label="Average cycle time" value={formatDays(stats.averageCycleTimeMs)} />
      </dl>
    </div>
  )
}

function StatTile({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="overview-stats__tile" data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
