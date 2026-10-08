import { useRef, useState } from 'react'
import { formatDays, overviewStats } from '@shared/planning/stats'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Popover, toIsoDate } from '../../ui'
import { ChevronDown } from '../../ui/icons'

/**
 * The Overview's four numbers as tiles, and a "More numbers" popover with
 * the rest until reports replace it (P6.2).
 */
export function OverviewStats({ ws }: { ws: PlanningWorkspace }) {
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)
  const stats = overviewStats(ws.workItems, ws.projectMetrics, Date.now(), toIsoDate(new Date()))
  const metrics = ws.projectMetrics
  const more: Array<[string, string]> = [
    ['Active goals', String(ws.goals.filter((goal) => goal.status === 'active').length)],
    ['Decisions', String(ws.decisions.length)],
    ['Ready', String(ws.itemsByStatus.get('ready')?.length ?? 0)],
    ['In progress', String(ws.itemsByStatus.get('active')?.length ?? 0)],
    [
      'Blocked or in review',
      String(
        (ws.itemsByStatus.get('blocked')?.length ?? 0) +
          (ws.itemsByStatus.get('review')?.length ?? 0)
      )
    ],
    ...(metrics
      ? ([
          ['Done, all time', String(metrics.completedCount)],
          ['Average lead time', formatDays(metrics.averageLeadTimeMs)],
          ['Average wait for open tasks', formatDays(metrics.averageQueueAgeMs)],
          ['Time spent blocked', formatDays(metrics.totalBlockedTimeMs)]
        ] as Array<[string, string]>)
      : [])
  ]

  return (
    <div className="overview-stats">
      <dl className="overview-stats__tiles" role="group" aria-label="Project numbers">
        <StatTile label="Open" value={String(stats.open)} />
        <StatTile label="Done this week" value={String(stats.doneThisWeek)} />
        <StatTile
          label="Overdue"
          value={String(stats.overdue)}
          tone={stats.overdue > 0 ? 'danger' : undefined}
        />
        <StatTile label="Average cycle time" value={formatDays(stats.averageCycleTimeMs)} />
      </dl>
      <Button
        ref={moreRef}
        variant="ghost"
        size="sm"
        iconEnd={ChevronDown}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((open) => !open)}
      >
        More numbers
      </Button>
      <Popover
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        anchorRef={moreRef}
        label="More numbers"
        placement="bottom-end"
      >
        <dl className="overview-stats__more">
          {more.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Popover>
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
