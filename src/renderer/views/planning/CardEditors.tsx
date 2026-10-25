import { useMemo, type ReactNode, type RefObject } from 'react'
import type {
  EstimateUnit,
  PlanningWorkItem,
  UpdatePlanningWorkItemInput
} from '@shared/ostler-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Checkbox, MenuList, Popover } from '../../ui'
import { AssigneeField } from './AssigneeField'
import { TaskLabelsField } from './TaskLabelsField'
import { frequentLabels } from '@shared/planning/frequent-labels'
import { DateEditor, EstimateEditor, priorityMenuEntries } from './inline-editors'
import { t } from '@shared/i18n'

/** The fields a Board card edits in place; anything else opens the drawer. */
export type CardEditField = 'priority' | 'due' | 'assignee' | 'checklist' | 'estimate' | 'labels'

/**
 * A card's field edited where it is shown (the Board, the Matrix): the List's
 * editors, hung from the chip that was clicked, saving through
 * `updateWorkItemInline` as the List and the drawer do.
 */
export function CardEditor({
  field,
  anchor,
  item,
  ws,
  done,
  estimateUnit,
  onClose
}: {
  field: CardEditField
  anchor: RefObject<HTMLElement | null>
  item: PlanningWorkItem
  ws: PlanningWorkspace
  done: boolean
  estimateUnit: EstimateUnit
  onClose: () => void
}) {
  const save = (patch: UpdatePlanningWorkItemInput) => {
    onClose()
    void ws.updateWorkItemInline(item, patch)
  }

  switch (field) {
    case 'priority':
      return (
        <MenuList
          label={t('views:listCells.priority2', { itemTitle: item.title })}
          entries={priorityMenuEntries(item.priority, (priority) => save({ priority }))}
          open
          onClose={onClose}
          anchorRef={anchor}
        />
      )
    case 'due':
      return (
        <DateEditor
          anchor={anchor}
          label={t('views:listCells.dueDate')}
          initial={item.targetDate}
          due={!done}
          onClose={onClose}
          onSave={(targetDate) => {
            if (targetDate !== item.targetDate) save({ targetDate })
            else onClose()
          }}
        />
      )
    case 'estimate':
      return (
        <EstimateEditor
          anchor={anchor}
          initial={item.estimate}
          unit={estimateUnit}
          onClose={onClose}
          onSave={(estimate) => {
            if (estimate !== item.estimate) save({ estimate })
            else onClose()
          }}
        />
      )
    case 'assignee':
      return (
        <CardPopover
          anchor={anchor}
          label={t('views:listCells.assignee', { itemTitle: item.title })}
          onClose={onClose}
        >
          <AssigneeField
            projectId={item.projectId}
            value={item.assigneeId}
            onChange={(assigneeId) => {
              if (assigneeId !== item.assigneeId) save({ assigneeId })
            }}
          />
        </CardPopover>
      )
    case 'labels':
      return <LabelsEditor anchor={anchor} item={item} ws={ws} onClose={onClose} />
    case 'checklist':
      return <ChecklistEditor anchor={anchor} item={item} ws={ws} onClose={onClose} />
  }
}

function CardPopover({
  anchor,
  label,
  onClose,
  children
}: {
  anchor: RefObject<HTMLElement | null>
  label: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Popover open onClose={onClose} anchorRef={anchor} label={label} className="list-editor">
      {children}
    </Popover>
  )
}

/** Labels added and taken off in a row, so it stays open; each change saves. */
function LabelsEditor({
  anchor,
  item,
  ws,
  onClose
}: {
  anchor: RefObject<HTMLElement | null>
  item: PlanningWorkItem
  ws: PlanningWorkspace
  onClose: () => void
}) {
  // Worked out when the editor opens, not on each of hundreds of cards (P9.1).
  const known = useMemo(
    () => [...new Set(ws.workItems.flatMap((task) => task.labels))].sort(),
    [ws.workItems]
  )
  const frequent = useMemo(() => frequentLabels(ws.workItems), [ws.workItems])
  return (
    <CardPopover
      anchor={anchor}
      label={t('views:listCells.labels', { itemTitle: item.title })}
      onClose={onClose}
    >
      <TaskLabelsField
        labels={item.labels}
        known={known}
        frequent={frequent}
        colorOf={ws.labelColor}
        onChange={(labels) => void ws.updateWorkItemInline(item, { labels })}
      />
    </CardPopover>
  )
}

/** The checklist ticked off in place; its wording is changed in the drawer. */
function ChecklistEditor({
  anchor,
  item,
  ws,
  onClose
}: {
  anchor: RefObject<HTMLElement | null>
  item: PlanningWorkItem
  ws: PlanningWorkspace
  onClose: () => void
}) {
  const checked = new Set(item.checkedCriteria)
  return (
    <CardPopover anchor={anchor} label={t('tasks:workItemDrawer.checklist')} onClose={onClose}>
      <ul className="task-card-checklist">
        {item.acceptanceCriteria.map((text) => (
          <li key={text}>
            <Checkbox
              label={text}
              checked={checked.has(text)}
              onChange={(event) =>
                void ws.setWorkItemChecklistItemChecked(item, text, event.currentTarget.checked)
              }
            />
          </li>
        ))}
      </ul>
    </CardPopover>
  )
}
