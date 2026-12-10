import { useState } from 'react'
import type { PlanningWorkItem } from '@shared/ostler-api'
import { Button, Combobox, Dialog, InlineAlert } from '../../ui'
import { t } from '@shared/i18n'

/** What the dialog needs from the workspace; the tests pass a fake. */
export interface MakeSubtaskDialogWorkspace {
  workItems: PlanningWorkItem[]
  makeSubtaskOf(item: PlanningWorkItem, parentId: string | null): Promise<string | null>
  setSubtaskTarget(item: PlanningWorkItem | null): void
}

/**
 * The tasks `target` may move under: live tasks of its project, never itself
 * or one of its own subtasks (that would make a loop). Depth and waits-on
 * links are checked by the main process, which says why it refuses.
 */
export function parentCandidates(
  target: PlanningWorkItem,
  items: readonly PlanningWorkItem[]
): PlanningWorkItem[] {
  const below = new Set<string>([target.id])
  let grew = true
  while (grew) {
    grew = false
    for (const item of items) {
      if (item.parentWorkItemId && below.has(item.parentWorkItemId) && !below.has(item.id)) {
        below.add(item.id)
        grew = true
      }
    }
  }
  return items.filter(
    (item) =>
      !below.has(item.id) &&
      !item.deletedAt &&
      !item.archivedAt &&
      item.id !== target.parentWorkItemId
  )
}

/**
 * Make subtask of: pick the task this one belongs under. It becomes a full
 * subtask, shown inside its parent's card on the Board, and its parent waits
 * on it until it is done. A subtask can go back to the top level from here.
 */
export function MakeSubtaskDialog({
  ws,
  target
}: {
  ws: MakeSubtaskDialogWorkspace
  target: PlanningWorkItem
}) {
  const [parentId, setParentId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => ws.setSubtaskTarget(null)
  const submit = async (to: string | null) => {
    if (busy) return
    setBusy(true)
    setError(null)
    const failure = await ws.makeSubtaskOf(target, to)
    setBusy(false)
    if (failure) setError(failure)
  }
  return (
    <Dialog
      open
      size="sm"
      title={t('tasks:makeSubtask.title', { title: target.title })}
      onClose={close}
      footer={
        <>
          {target.parentWorkItemId && (
            <Button variant="secondary" disabled={busy} onClick={() => void submit(null)}>
              {t('tasks:makeSubtask.topLevel')}
            </Button>
          )}
          <Button variant="secondary" onClick={close}>
            {t('common:confirm.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy || !parentId}
            onClick={() => void submit(parentId)}
          >
            {t('tasks:makeSubtask.confirm')}
          </Button>
        </>
      }
    >
      <p>{t('tasks:makeSubtask.explain')}</p>
      <Combobox
        label={t('tasks:makeSubtask.parent')}
        placeholder={t('tasks:taskLinks.pickTask')}
        emptyText={t('tasks:taskLinks.noMatchingTasks')}
        options={parentCandidates(target, ws.workItems).map((candidate) => ({
          value: candidate.id,
          label: candidate.title
        }))}
        value={parentId}
        onChange={(id) => setParentId(id)}
      />
      {error && (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      )}
    </Dialog>
  )
}
