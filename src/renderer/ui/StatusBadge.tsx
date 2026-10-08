import type { PlanningWorkItemStatus } from '@shared/nexus-api'
import { taskStatusLabel } from '@shared/task-labels'
import {
  Ban,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Eye,
  Icon,
  type LucideIcon
} from './icons'
import { cx } from './cx'
import './StatusBadge.css'

/** Status icons (design-system.md, "Status, priority and project colours"). */
export const STATUS_ICONS: Record<PlanningWorkItemStatus, LucideIcon> = {
  backlog: CircleDashed,
  ready: Circle,
  active: CircleDot,
  blocked: Ban,
  review: Eye,
  done: CircleCheck
}

export interface StatusBadgeProps {
  status: PlanningWorkItemStatus
  /** Icon only; the word moves to the accessible name. */
  iconOnly?: boolean
  className?: string
}

/** A task's status: its icon and its glossary word, both from one source. */
export function StatusBadge({ status, iconOnly = false, className }: StatusBadgeProps) {
  const label = taskStatusLabel(status)
  return (
    <span
      className={cx('ui-status-badge', `ui-status-badge--${status}`, className)}
      {...(iconOnly ? { role: 'img', 'aria-label': label, title: label } : {})}
    >
      <Icon icon={STATUS_ICONS[status]} />
      {!iconOnly && <span>{label}</span>}
    </span>
  )
}
