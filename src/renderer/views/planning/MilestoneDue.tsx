import type { PlanningMilestone } from '@shared/nexus-api'
import { cardDue } from './card-due'
import './MilestoneDue.css'

/** "Due Tomorrow", "Due 12 Nov", or "No due date", toned like a card's due date. */
export function MilestoneDue({ milestone }: { milestone: PlanningMilestone }) {
  if (!milestone.targetDate) return <span className="milestone-due">No due date</span>
  const due = cardDue(
    milestone.targetDate,
    milestone.status === 'complete' || milestone.status === 'archived'
  )
  if (!due) return <span className="milestone-due">Due {milestone.targetDate}</span>
  return (
    <span className="milestone-due" data-tone={due.tone} title={due.title}>
      Due {due.text}
    </span>
  )
}
