import type { ProjectViewProps } from '../../navigation/view-props'
import { GoalsMilestonesPanel } from '../planning/GoalsMilestonesPanel'
import { MilestonesPortfolio } from '../planning/MilestonesPortfolio'
import { Button } from '../../ui'
import { Plus } from '../../ui/icons'

/** Goals and milestones, then the milestone portfolio with its readiness. */
export function MilestonesTab({ ws }: ProjectViewProps) {
  return (
    <div className="nexus-workspace-stack">
      <div className="nexus-workspace-view-actions" role="group" aria-label="Milestone actions">
        <Button icon={Plus} onClick={() => ws.setCreateMode('goal')}>
          New goal
        </Button>
        <Button icon={Plus} onClick={() => ws.setCreateMode('milestone')}>
          New milestone
        </Button>
      </div>
      <GoalsMilestonesPanel ws={ws} />
      <MilestonesPortfolio ws={ws} />
    </div>
  )
}
