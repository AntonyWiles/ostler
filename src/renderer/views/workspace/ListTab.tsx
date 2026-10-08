import type { ProjectViewProps } from '../../navigation/view-props'
import { ListView } from '../planning/list/ListView'
import { Button } from '../../ui'
import { Sparkles } from '../../ui/icons'
import { t } from '@shared/i18n'

/** The List view, with "Suggest tasks" in its toolbar when AI is set up, as on the Board. */
export function ListTab({ ws, features, suggestTasks, reportView }: ProjectViewProps) {
  return (
    <ListView
      ws={ws}
      onViewOutput={reportView}
      toolbarEnd={
        features.ai ? (
          <Button
            variant="ai"
            size="sm"
            icon={Sparkles}
            loading={suggestTasks.busy}
            onClick={suggestTasks.start}
          >
            {suggestTasks.busy
              ? t('navigation:listTab.generating')
              : t('navigation:listTab.suggestTasks')}
          </Button>
        ) : null
      }
    />
  )
}
