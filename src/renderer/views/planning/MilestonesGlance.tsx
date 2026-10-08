import type { PlanningMilestone } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Card, EmptyState, ProgressBar, Section, toIsoDate } from '../../ui'
import { Milestone } from '../../ui/icons'
import { HealthBadge } from './HealthBadge'
import { MilestoneDue } from './MilestoneDue'
import { milestoneProgress } from './milestone-progress'

/** Open milestones (active first), each with its progress, due date and health. */
export function MilestonesGlance({
  ws,
  onOpenMilestones
}: {
  ws: PlanningWorkspace
  onOpenMilestones: () => void
}) {
  const today = toIsoDate(new Date())
  const open = ws.milestones
    .filter((milestone) => milestone.status === 'active' || milestone.status === 'planned')
    .sort(byActiveThenDue)

  return (
    <Section
      title="Milestones at a glance"
      actions={
        open.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={onOpenMilestones}>
            All milestones
          </Button>
        ) : undefined
      }
    >
      {open.length === 0 ? (
        <EmptyState
          headingLevel={3}
          icon={Milestone}
          title="No open milestones"
          description="A milestone is a point you deliver by. Link tasks to it to measure progress."
          action={
            <Button onClick={() => ws.setCreateMode('milestone')}>Create milestone</Button>
          }
        />
      ) : (
        <ul className="overview-milestones" aria-label="Open milestones">
          {open.map((milestone) => {
            const progress = milestoneProgress(milestone, ws.workItems, ws.projectedStatus, today)
            return (
              <li key={milestone.id}>
                <Card className="overview-milestone">
                  <div className="overview-milestone__head">
                    <span className="overview-milestone__name" title={milestone.name}>
                      {milestone.name}
                    </span>
                    <HealthBadge verdict={progress.health} />
                  </div>
                  <ProgressBar
                    label={`${milestone.name} progress`}
                    value={progress.byStatus.done.length}
                    max={Math.max(progress.linked.length, 1)}
                    valueText={`${progress.byStatus.done.length} of ${progress.linked.length} done`}
                    tone={progress.health.health === 'on-track' ? 'success' : 'accent'}
                  />
                  <div className="overview-milestone__meta">
                    <span>
                      {progress.byStatus.done.length} of {progress.linked.length} done
                    </span>
                    <MilestoneDue milestone={milestone} />
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function byActiveThenDue(left: PlanningMilestone, right: PlanningMilestone): number {
  if (left.status !== right.status) return left.status === 'active' ? -1 : 1
  if (left.targetDate && right.targetDate) return left.targetDate.localeCompare(right.targetDate)
  if (left.targetDate) return -1
  if (right.targetDate) return 1
  return left.name.localeCompare(right.name)
}
