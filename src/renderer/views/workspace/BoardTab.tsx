import type { ProjectViewProps } from '../../navigation/view-props'
import { BoardView } from '../planning/BoardView'
import { Button } from '../../ui'
import { Sparkles } from '../../ui/icons'

/** The Kanban board, with "Suggest tasks" in its toolbar when AI is set up. */
export function BoardTab({ ws, features, suggestTasks }: ProjectViewProps) {
  return (
    <BoardView
      ws={ws}
      toolbarEnd={
        features.ai ? (
          <Button
            variant="ai"
            size="sm"
            icon={Sparkles}
            loading={suggestTasks.busy}
            onClick={suggestTasks.start}
          >
            {suggestTasks.busy ? 'Generating…' : 'Suggest tasks…'}
          </Button>
        ) : null
      }
    />
  )
}
