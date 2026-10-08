import type { HarnessTaskStage } from '../project-detail/types'
import { Badge, STATUS_ICONS, type BadgeTone } from '../../ui'
import type { LucideIcon } from '../../ui/icons'

/**
 * An agent run's state, drawn like a task's StatusBadge (the same icons and
 * tones for the same meaning) but with the queue's own words: "Next to start"
 * and "Queued #3" say more than the task status "Ready" would.
 */
const STAGE_LOOK: Record<HarnessTaskStage, { icon: LucideIcon; tone: BadgeTone }> = {
  queued: { icon: STATUS_ICONS.ready, tone: 'info' },
  starting: { icon: STATUS_ICONS.active, tone: 'accent' },
  claimed: { icon: STATUS_ICONS.active, tone: 'accent' },
  complete: { icon: STATUS_ICONS.done, tone: 'success' },
  cancelled: { icon: STATUS_ICONS.backlog, tone: 'neutral' }
}

export function agentRunStateLabel(stage: HarnessTaskStage, queuePosition: number): string {
  if (stage === 'queued')
    return queuePosition === 0 ? 'Next to start' : `Queued #${queuePosition + 1}`
  if (stage === 'starting') return 'Starting'
  if (stage === 'claimed') return 'In progress'
  if (stage === 'complete') return 'Complete'
  return 'Cancelled'
}

export function AgentRunBadge({
  stage,
  queuePosition
}: {
  stage: HarnessTaskStage
  queuePosition: number
}) {
  const look = STAGE_LOOK[stage]
  return (
    <Badge tone={look.tone} icon={look.icon} className="agents-run-state">
      {agentRunStateLabel(stage, queuePosition)}
    </Badge>
  )
}
