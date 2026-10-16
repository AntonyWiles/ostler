import { useCallback, useEffect, useState } from 'react'
import type { PlanningTaskType } from '@shared/nexus-api'
import { PROJECT_COLORS, paletteColorFor } from '@shared/project-colors'
import { MAX_TASK_TYPES, MAX_TASK_TYPE_NAME_LENGTH } from '@shared/task-types'
import { Button, IconButton, TextField, useToast } from '../ui'
import { ArrowDown, ArrowUp, Pencil, Trash2 } from '../ui/icons'
import { ProjectColorPicker } from '../components/ProjectColorPicker'
import { TaskTypeIcon } from './TaskTypeIcon'
import { TaskTypeIconPicker } from './TaskTypeIconPicker'
import '../components/ProjectLabelsManager.css'
import './ProjectTaskTypesManager.css'
import { t } from '@shared/i18n'

/**
 * A project's task types (N2.7a) in Project settings: add, rename, choose an
 * icon and a colour, move up and down, and delete. Deleting clears the type
 * from its tasks at once and offers undo, which puts both back.
 */
export function ProjectTaskTypesManager({
  projectId,
  onError,
  onSaved
}: {
  projectId: string
  onError: (error: string | null) => void
  onSaved: () => void
}) {
  const { toastUndo } = useToast()
  const [types, setTypes] = useState<PlanningTaskType[] | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    const result = await window.nexusAPI.getPlanningTaskTypes(projectId)
    if (result.ok) setTypes(result.value)
    else onError(result.error)
  }, [projectId, onError])

  useEffect(() => {
    void load()
  }, [load])

  const saved = async () => {
    onError(null)
    await load()
    onSaved()
  }

  const add = async () => {
    const name = newName.trim()
    if (!name) return
    setAdding(true)
    try {
      const result = await window.nexusAPI.createPlanningTaskType(projectId, { name })
      if (!result.ok) return onError(result.error)
      setNewName('')
      await saved()
    } finally {
      setAdding(false)
    }
  }

  const move = async (index: number, by: -1 | 1) => {
    if (!types) return
    const order = types.map((type) => type.id)
    const [moved] = order.splice(index, 1)
    order.splice(index + by, 0, moved)
    const result = await window.nexusAPI.reorderPlanningTaskTypes(projectId, order)
    if (!result.ok) return onError(result.error)
    setTypes(result.value)
    onSaved()
  }

  const remove = async (type: PlanningTaskType) => {
    const result = await window.nexusAPI.deletePlanningTaskType(type.id)
    if (!result.ok) return onError(result.error)
    await saved()
    const deletion = result.value
    toastUndo(
      t('tasks:taskTypes.deleted', { count: deletion.taskIds.length, name: type.name }),
      async () => {
        const restored = await window.nexusAPI.restorePlanningTaskType(deletion)
        if (!restored.ok) return onError(restored.error)
        await saved()
      }
    )
  }

  if (types === null) return null

  return (
    <div className="project-task-types">
      {types.length === 0 ? (
        <p className="nexus-project-settings-muted">{t('tasks:taskTypes.none')}</p>
      ) : (
        <ul className="project-labels" aria-label={t('tasks:taskTypes.title')}>
          {types.map((type, index) =>
            editing === type.id ? (
              <li key={type.id} className="project-labels__row is-editing">
                <TaskTypeEditor
                  type={type}
                  onCancel={() => setEditing(null)}
                  onSave={async (updates) => {
                    const result = await window.nexusAPI.updatePlanningTaskType(type.id, updates)
                    if (!result.ok) return onError(result.error)
                    setEditing(null)
                    await saved()
                  }}
                />
              </li>
            ) : (
              <li key={type.id} className="project-labels__row">
                <TaskTypeIcon type={type} />
                <span className="project-labels__name">{type.name}</span>
                <IconButton
                  size="sm"
                  icon={ArrowUp}
                  label={t('tasks:taskTypes.moveUp', { name: type.name })}
                  disabled={index === 0}
                  onClick={() => void move(index, -1)}
                />
                <IconButton
                  size="sm"
                  icon={ArrowDown}
                  label={t('tasks:taskTypes.moveDown', { name: type.name })}
                  disabled={index === types.length - 1}
                  onClick={() => void move(index, 1)}
                />
                <IconButton
                  size="sm"
                  icon={Pencil}
                  label={t('tasks:taskTypes.edit', { name: type.name })}
                  onClick={() => setEditing(type.id)}
                />
                <IconButton
                  size="sm"
                  icon={Trash2}
                  label={t('tasks:taskTypes.delete', { name: type.name })}
                  onClick={() => void remove(type)}
                />
              </li>
            )
          )}
        </ul>
      )}
      {types.length < MAX_TASK_TYPES ? (
        <form
          className="project-task-types__add"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <TextField
            label={t('tasks:taskTypes.newName')}
            value={newName}
            maxLength={MAX_TASK_TYPE_NAME_LENGTH}
            placeholder={t('tasks:taskTypes.newPlaceholder')}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            type="submit"
            loading={adding}
            disabled={!newName.trim()}
          >
            {t('tasks:taskTypes.add')}
          </Button>
        </form>
      ) : (
        <p className="nexus-project-settings-muted">
          {t('tasks:taskTypes.atMost', { max: MAX_TASK_TYPES })}
        </p>
      )}
    </div>
  )
}

function TaskTypeEditor({
  type,
  onCancel,
  onSave
}: {
  type: PlanningTaskType
  onCancel: () => void
  onSave: (updates: { name: string; icon: string; color: string }) => Promise<void>
}) {
  const [name, setName] = useState(type.name)
  const [icon, setIcon] = useState(type.icon)
  const [color, setColor] = useState(type.color)
  const [busy, setBusy] = useState(false)
  // A colour from before the palette changed stays offered, so it can be kept.
  const colors = PROJECT_COLORS.includes(color) ? [...PROJECT_COLORS] : [color, ...PROJECT_COLORS]
  const save = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSave({ name: name.trim(), icon, color: color || paletteColorFor(name) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="project-labels__editor"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <TextField
        label={t('tasks:taskTypes.name')}
        value={name}
        maxLength={MAX_TASK_TYPE_NAME_LENGTH}
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
        }}
      />
      <TaskTypeIconPicker
        value={icon}
        onChange={setIcon}
        color={color}
        name={`task-type-icon-${type.id}`}
      />
      <ProjectColorPicker
        colors={colors}
        value={color}
        onChange={setColor}
        name={`task-type-colour-${type.id}`}
      />
      <div className="project-labels__editor-actions">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {t('tasks:taskTypes.cancel')}
        </Button>
        <Button size="sm" variant="primary" type="submit" loading={busy} disabled={!name.trim()}>
          {t('tasks:taskTypes.save')}
        </Button>
      </div>
    </form>
  )
}
