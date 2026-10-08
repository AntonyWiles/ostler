import { useState } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Select, StatusBadge, TextField } from '../../ui'
import { Plus } from '../../ui/icons'
import { TaskDrawerSection } from './TaskDrawerSection'

/** 1 for a top-level item, 2 for its child, 3 for its grandchild. */
function depthOf(item: PlanningWorkItem, byId: Map<string, PlanningWorkItem>): number {
  let depth = 1
  let current: PlanningWorkItem = item
  const seen = new Set<string>([item.id])
  while (current.parentWorkItemId) {
    const parent = byId.get(current.parentWorkItemId)
    if (!parent || seen.has(parent.id)) break
    seen.add(parent.id)
    depth++
    current = parent
  }
  return depth
}

/** Distinct (phaseNumber, phaseName) pairs already used by children of `parentId`, sorted by phase number. */
export function subtaskPhasesOf(
  workItems: PlanningWorkItem[],
  parentId: string
): { number: number; name: string }[] {
  const byNumber = new Map<number, string>()
  for (const child of workItems) {
    if (child.parentWorkItemId === parentId && child.subtaskPhaseNumber != null) {
      byNumber.set(child.subtaskPhaseNumber, child.subtaskPhaseName)
    }
  }
  return Array.from(byNumber.entries())
    .map(([number, name]) => ({ number, name }))
    .sort((a, b) => a.number - b.number)
}

const phaseLabel = (phase: { number: number; name: string }) =>
  `Phase ${phase.number}${phase.name ? `: ${phase.name}` : ''}`

/** A task's subtasks by phase, and adding one (up to three levels deep). */
export function TaskSubtasksSection({
  ws,
  item,
  openTask
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
  /** Opens another task in the drawer (asking first about unsaved edits). */
  openTask: (task: PlanningWorkItem) => void
}) {
  const [adding, setAdding] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [phaseChoice, setPhaseChoice] = useState('')
  const [newPhaseName, setNewPhaseName] = useState('')

  const depth = depthOf(item, ws.workItemsById)
  const children = ws.workItems.filter((candidate) => candidate.parentWorkItemId === item.id)
  const phases = subtaskPhasesOf(ws.workItems, item.id)
  const nextPhaseNumber =
    phases.length > 0 ? Math.max(...phases.map((phase) => phase.number)) + 1 : 1
  const canAddSubtask = depth < 3

  if (children.length === 0 && !canAddSubtask) return null

  const addSubtask = async () => {
    const choice = phaseChoice || (phases.length === 0 ? 'new' : '')
    if (!newTitle.trim() || !choice) return
    const phaseNumber = choice === 'new' ? nextPhaseNumber : Number(choice)
    const phaseName =
      choice === 'new'
        ? newPhaseName.trim()
        : (phases.find((phase) => phase.number === phaseNumber)?.name ?? '')
    const created = await ws.createSubtask(item, newTitle.trim(), phaseNumber, phaseName)
    if (created) {
      setNewTitle('')
      setNewPhaseName('')
      setPhaseChoice('')
    }
  }
  const choice = phaseChoice || (phases.length === 0 ? 'new' : '')

  return (
    <TaskDrawerSection
      title={children.length > 0 ? `Subtasks (${children.length})` : 'Subtasks'}
      actions={
        canAddSubtask && !adding ? (
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setAdding(true)}>
            Add subtask
          </Button>
        ) : undefined
      }
    >
      {phases.map((phase) => (
        <div key={phase.number} className="task-subtasks__phase">
          <h4 className="task-subtasks__phase-label">{phaseLabel(phase)}</h4>
          <ul className="task-subtasks__list">
            {children
              .filter((child) => (child.subtaskPhaseNumber ?? 1) === phase.number)
              .map((child) => (
                <li key={child.id} className="task-subtasks__row">
                  <StatusBadge status={ws.projectedStatus(child)} iconOnly />
                  <button
                    type="button"
                    className="task-subtasks__open"
                    onClick={() => openTask(child)}
                  >
                    {child.title}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {children.length === 0 && !adding && (
        <p className="task-drawer__muted">No subtasks. Split this task into steps.</p>
      )}
      {!canAddSubtask && (
        <p className="task-drawer__muted">
          Subtasks nest up to three levels deep. This task is already at the limit.
        </p>
      )}
      {canAddSubtask && adding && (
        <div className="task-subtasks__add">
          <TextField
            label="New subtask title"
            hideLabel
            placeholder="New subtask title"
            autoFocus
            value={newTitle}
            onChange={(event) => setNewTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void addSubtask()
              }
            }}
          />
          <Select
            label="New subtask phase"
            hideLabel
            size="sm"
            value={choice}
            onChange={(event) => setPhaseChoice(event.target.value)}
            options={[
              ...(phases.length > 0
                ? [{ value: '', label: 'Choose a phase…', disabled: true }]
                : []),
              ...phases.map((phase) => ({ value: String(phase.number), label: phaseLabel(phase) })),
              { value: 'new', label: `New phase (Phase ${nextPhaseNumber})` }
            ]}
          />
          {choice === 'new' && (
            <TextField
              label="New phase name"
              hideLabel
              placeholder="Phase name (optional)"
              value={newPhaseName}
              onChange={(event) => setNewPhaseName(event.target.value)}
            />
          )}
          <div className="task-subtasks__add-actions">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={ws.busy || !newTitle.trim() || !choice}
              onClick={() => void addSubtask()}
            >
              Add subtask
            </Button>
          </div>
        </div>
      )}
    </TaskDrawerSection>
  )
}
