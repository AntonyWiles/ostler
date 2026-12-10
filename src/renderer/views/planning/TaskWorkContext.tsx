import type { PlanningWorkItem } from '@shared/ostler-api'
import { t } from '@shared/i18n'

/**
 * Where a task's work happens, in the drawer: its branch, the doc that owns
 * it, and the agent that says it is working on it now. Agents set these over
 * the automation API; shown only when the task has any of them.
 */
export function TaskWorkContext({ item }: { item: PlanningWorkItem }) {
  const { branch, docPath, workingOn } = item
  if (!branch && !docPath && !workingOn) return null
  return (
    <div className="task-drawer__panel task-work-context">
      {branch && (
        <div>
          {t('tasks:workContext.branch')} <code>{branch}</code>
        </div>
      )}
      {docPath && (
        <div>
          {t('tasks:workContext.doc')} <code>{docPath}</code>
        </div>
      )}
      {workingOn && (
        <div>
          {t('tasks:workContext.workingOn', {
            agent: workingOn.agent,
            time: new Date(workingOn.since).toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit'
            })
          })}
          {workingOn.checkout && (
            <>
              {' '}
              {t('tasks:workContext.in')} <code>{workingOn.checkout}</code>
            </>
          )}
          {workingOn.uses && <> {t('tasks:workContext.uses', { uses: workingOn.uses })}</>}
        </div>
      )}
    </div>
  )
}
