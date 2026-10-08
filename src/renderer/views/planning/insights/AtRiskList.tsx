import type { ReportAtRisk, ReportTaskRef } from '@shared/nexus-api'
import { plural } from '@shared/plural'
import { Card, StatusBadge, relativeDateText } from '../../../ui'
import { CircleCheck, Icon } from '../../../ui/icons'
import { shortDate } from './report-format'

const DAY = 86_400_000

interface Row {
  key: string
  task?: ReportTaskRef
  title: string
  hint: string
  onOpen?: () => void
}

/**
 * Overdue, long-blocked and conflicting tasks, and milestones behind pace,
 * each task row opening that task. A forecast is a range of days, never a
 * date promise.
 */
export function AtRiskList({
  atRisk,
  now,
  onOpenTask,
  onOpenMilestones
}: {
  atRisk: ReportAtRisk
  now: number
  onOpenTask: (taskId: string) => void
  onOpenMilestones: () => void
}) {
  const groups: Array<{ label: string; rows: Row[] }> = [
    {
      label: 'Overdue',
      rows: atRisk.overdue.map((task) => ({
        key: `overdue:${task.id}`,
        task,
        title: task.title,
        hint: task.targetDate ? `Due ${relativeDateText(task.targetDate)}` : 'Overdue',
        onOpen: () => onOpenTask(task.id)
      }))
    },
    {
      label: 'Blocked for more than 3 days',
      rows: atRisk.blocked.map((task) => ({
        key: `blocked:${task.id}`,
        task,
        title: task.title,
        hint: `Blocked for ${plural(Math.floor((now - task.blockedSince) / DAY), 'day')}`,
        onOpen: () => onOpenTask(task.id)
      }))
    },
    {
      label: 'Dependency conflicts',
      rows: atRisk.conflicts.map((conflict) => ({
        key: `conflict:${conflict.task.id}:${conflict.dependency.id}`,
        task: conflict.task,
        title: conflict.task.title,
        hint: `Starts ${shortDate(conflict.start)}, before “${conflict.dependency.title}” is due ${shortDate(conflict.dependencyDue)}`,
        onOpen: () => onOpenTask(conflict.task.id)
      }))
    },
    {
      label: 'Milestones likely to be late',
      rows: atRisk.lateMilestones.map((milestone) => ({
        key: `milestone:${milestone.milestoneId}`,
        title: milestone.name,
        hint: milestone.reason,
        onOpen: onOpenMilestones
      }))
    }
  ].filter((group) => group.rows.length > 0)

  return (
    <section className="insights-risk" aria-labelledby="insights-risk-title">
      <h3 id="insights-risk-title" className="ui-chart-frame__title">
        At risk
      </h3>
      <p className="ui-chart-frame__summary">{atRisk.summary}</p>
      {groups.length === 0 ? (
        <Card>
          <p className="overview-quiet">
            <Icon icon={CircleCheck} />
            Nothing needs attention here.
          </p>
        </Card>
      ) : (
        groups.map((group) => (
          <div key={group.label} className="insights-risk__group">
            <h4 className="insights-risk__label">{group.label}</h4>
            <ul className="overview-rows" aria-label={group.label}>
              {group.rows.map((row) => (
                <li key={row.key}>
                  <button type="button" className="overview-row" onClick={row.onOpen}>
                    {row.task && <StatusBadge status={row.task.status} iconOnly />}
                    <span className="overview-row__title" title={row.title}>
                      {row.title}
                    </span>
                    <span className="overview-row__hint">{row.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {atRisk.unforecastMilestones.length > 0 && (
        <p className="overview-muted">
          Not forecast yet:{' '}
          {atRisk.unforecastMilestones.map((milestone) => milestone.name).join(', ')}.{' '}
          {atRisk.unforecastMilestones[0].reason}
        </p>
      )}
    </section>
  )
}
