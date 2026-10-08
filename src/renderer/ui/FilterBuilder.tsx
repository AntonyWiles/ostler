import { useRef, useState } from 'react'
import {
  CHECKLIST_VALUES,
  FIELD_SPECS,
  RELATIVE_DATE_LABELS,
  defaultCondition,
  describeCondition,
  describeValue,
  fieldSpec,
  opSpec,
  type FilterNames,
  type RelativeDate,
  type TaskFilter,
  type TaskFilterCondition,
  type TaskFilterField,
  type TaskFilterOp
} from '@shared/task-filter'
import { TASK_PRIORITIES, TASK_STATUSES } from '@shared/task-labels'
import { Button } from './Button'
import { Checkbox } from './Checkbox'
import { DateField } from './DateField'
import { NumberField } from './NumberField'
import { Popover } from './Popover'
import { Select } from './Select'
import { TextField } from './TextField'
import { Icon, ListFilter, Plus, X } from './icons'
import './FilterBuilder.css'
import { t } from '@shared/i18n'

export interface FilterChoice {
  value: string
  label: string
}

/** The records a condition's list can pick from. */
export interface FilterChoices {
  people: FilterChoice[]
  milestones: FilterChoice[]
  goals: FilterChoice[]
  labels: FilterChoice[]
}

export interface FilterBuilderProps {
  value: TaskFilter
  onChange: (next: TaskFilter) => void
  choices: FilterChoices
  /** Names for ids in the chips' words. */
  names?: FilterNames
  /** Fields not to offer (a view that has no use for one). */
  hiddenFields?: readonly TaskFilterField[]
  className?: string
}

/**
 * The task filter as editable chips (P5.7): each condition reads as words
 * ("Due is this week") and opens its editor when clicked, with a remove
 * button; "Add filter" picks a field; all or any; Clear. Every view's
 * toolbar uses it, over the one `TaskFilter` model.
 */
export function FilterBuilder({
  value,
  onChange,
  choices,
  names = {},
  hiddenFields = [],
  className
}: FilterBuilderProps) {
  const addRef = useRef<HTMLButtonElement | null>(null)
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const fields = FIELD_SPECS.filter((spec) => !hiddenFields.includes(spec.field))

  const setConditions = (conditions: TaskFilterCondition[]) => onChange({ ...value, conditions })
  const replaceAt = (index: number, condition: TaskFilterCondition) =>
    setConditions(value.conditions.map((entry, at) => (at === index ? condition : entry)))
  const removeAt = (index: number) => {
    setEditing(null)
    setConditions(value.conditions.filter((_, at) => at !== index))
    addRef.current?.focus()
  }
  const add = (field: TaskFilterField) => {
    setAdding(false)
    setConditions([...value.conditions, defaultCondition(field)])
    // Open the new chip's editor once it is rendered.
    setEditing(value.conditions.length)
  }

  const editingRef = {
    get current() {
      return editing === null ? null : (chipRefs.current[editing] ?? null)
    }
  }

  return (
    <div
      role="group"
      aria-label={t('common:filterBuilder.filters')}
      className={['ui-filter-builder', className].filter(Boolean).join(' ')}
    >
      {value.conditions.length > 1 && (
        <Select
          label={t('common:filterBuilder.match')}
          hideLabel
          size="sm"
          value={value.match}
          onChange={(event) =>
            onChange({ ...value, match: event.target.value === 'any' ? 'any' : 'all' })
          }
          options={[
            { value: 'all', label: t('common:filterBuilder.allFilters') },
            { value: 'any', label: t('common:filterBuilder.anyFilter') }
          ]}
        />
      )}
      {value.conditions.map((condition, index) => {
        const words = describeCondition(condition, names)
        return (
          <span key={index} className="ui-chip ui-filter-chip">
            <button
              type="button"
              ref={(element) => {
                chipRefs.current[index] = element
              }}
              className="ui-filter-chip__edit"
              aria-haspopup="dialog"
              aria-expanded={editing === index}
              aria-label={t('common:filterBuilder.editFilter', { words })}
              onClick={() => setEditing(editing === index ? null : index)}
            >
              {words}
            </button>
            <button
              type="button"
              className="ui-chip__remove"
              aria-label={t('common:filterBuilder.removeFilter', { words })}
              title={t('common:filterBuilder.removeFilter2')}
              onClick={() => removeAt(index)}
            >
              <Icon icon={X} />
            </button>
          </span>
        )
      })}
      <Button
        ref={addRef}
        size="sm"
        variant="ghost"
        icon={value.conditions.length === 0 ? ListFilter : Plus}
        aria-haspopup="dialog"
        aria-expanded={adding}
        onClick={() => setAdding((open) => !open)}
      >
        {t('common:filterBuilder.addFilter')}
      </Button>
      {value.conditions.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          icon={X}
          onClick={() => {
            setEditing(null)
            onChange({ match: 'all', conditions: [] })
          }}
        >
          {t('common:filterBuilder.clear')}
        </Button>
      )}

      <Popover
        open={adding}
        onClose={() => setAdding(false)}
        anchorRef={addRef}
        label={t('common:filterBuilder.addFilter')}
        className="ui-filter-builder__fields"
      >
        <ul className="ui-filter-builder__field-list">
          {fields.map((spec) => (
            <li key={spec.field}>
              <button
                type="button"
                className="ui-filter-builder__field"
                onClick={() => add(spec.field)}
              >
                {spec.label}
              </button>
            </li>
          ))}
        </ul>
      </Popover>

      {editing !== null && value.conditions[editing] && (
        <Popover
          open
          onClose={() => setEditing(null)}
          anchorRef={editingRef}
          label={t('common:filterBuilder.editFilterField', {
            field: fieldSpec(value.conditions[editing].field)?.label ?? ''
          })}
          className="ui-filter-builder__editor"
        >
          <ConditionEditor
            condition={value.conditions[editing]}
            choices={choices}
            names={names}
            onChange={(next) => replaceAt(editing, next)}
          />
          <div className="ui-filter-builder__editor-actions">
            <Button size="sm" variant="ghost" onClick={() => removeAt(editing)}>
              {t('common:filterBuilder.remove')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
              {t('common:filterBuilder.done')}
            </Button>
          </div>
        </Popover>
      )}
    </div>
  )
}

function ConditionEditor({
  condition,
  choices,
  names,
  onChange
}: {
  condition: TaskFilterCondition
  choices: FilterChoices
  names: FilterNames
  onChange: (next: TaskFilterCondition) => void
}) {
  const spec = fieldSpec(condition.field)!
  const operator = opSpec(condition.field, condition.op) ?? spec.ops[0]

  const changeOp = (op: TaskFilterOp) => {
    const next = spec.ops.find((candidate) => candidate.op === op)!
    // Keep the value while it still fits the new operator's kind.
    const value =
      next.kind === operator.kind ? condition.value : defaultValueFor(condition.field, op)
    onChange({ ...condition, op, value })
  }

  const listChoices = (): FilterChoice[] => {
    switch (operator.kind) {
      case 'statuses':
        return TASK_STATUSES.map((status) => ({
          value: status,
          label: describeValue(condition, status)
        }))
      case 'priorities':
        return [...TASK_PRIORITIES].reverse().map((priority) => ({
          value: priority,
          label: describeValue(condition, priority)
        }))
      case 'people':
        return [
          { value: 'me', label: t('common:filterBuilder.me') },
          { value: 'nobody', label: t('common:filterBuilder.nobody') },
          ...choices.people
        ]
      case 'labels':
        return choices.labels
      case 'milestones':
        return [
          { value: 'none', label: t('common:filterBuilder.noMilestone') },
          ...choices.milestones
        ]
      case 'goals':
        return [{ value: 'none', label: t('common:filterBuilder.noGoal') }, ...choices.goals]
      default:
        return []
    }
  }

  const list = Array.isArray(condition.value) ? condition.value : []
  const options = listChoices()
  // A value no longer offered (a removed person) stays listed so it can be unticked.
  for (const entry of list)
    if (!options.some((option) => option.value === entry))
      options.push({ value: entry, label: describeValue(condition, entry, names) })

  return (
    <div className="ui-filter-builder__condition">
      {spec.ops.length > 1 ? (
        <Select
          label={spec.label}
          size="sm"
          value={operator.op}
          onChange={(event) => changeOp(event.target.value as TaskFilterOp)}
          options={spec.ops.map((candidate) => ({ value: candidate.op, label: candidate.label }))}
        />
      ) : (
        <p className="ui-filter-builder__label">
          {spec.label} {operator.label}
        </p>
      )}
      {operator.kind === 'text' && (
        <TextField
          label={t('common:filterBuilder.words')}
          hideLabel
          data-autofocus
          maxLength={200}
          value={String(condition.value)}
          onChange={(event) => onChange({ ...condition, value: event.target.value })}
        />
      )}
      {options.length > 0 && (
        <fieldset className="ui-filter-builder__options">
          <legend className="ui-visually-hidden">{spec.label}</legend>
          {options.map((option) => (
            <Checkbox
              key={option.value}
              label={option.label}
              checked={list.includes(option.value)}
              onChange={(event) =>
                onChange({
                  ...condition,
                  value: event.target.checked
                    ? [...list, option.value]
                    : list.filter((entry) => entry !== option.value)
                })
              }
            />
          ))}
        </fieldset>
      )}
      {['labels'].includes(operator.kind) && options.length === 0 && (
        <p className="ui-filter-builder__label">{t('common:filterBuilder.noTaskProjectHas')}</p>
      )}
      {operator.kind === 'relativeDate' && (
        <Select
          label={t('common:filterBuilder.when')}
          hideLabel
          size="sm"
          value={String(condition.value)}
          onChange={(event) => onChange({ ...condition, value: event.target.value })}
          options={(operator.relative ?? []).map((relative: RelativeDate) => ({
            value: relative,
            label: RELATIVE_DATE_LABELS[relative]
          }))}
        />
      )}
      {operator.kind === 'date' && (
        <DateField
          label={t('common:filterBuilder.date')}
          hideLabel
          value={String(condition.value)}
          onChange={(date) => onChange({ ...condition, value: date })}
        />
      )}
      {operator.kind === 'number' && (
        <NumberField
          label={t('common:filterBuilder.estimate')}
          hideLabel
          min={0}
          max={1000}
          value={typeof condition.value === 'number' ? condition.value : null}
          onChange={(number) => onChange({ ...condition, value: number ?? 0 })}
        />
      )}
      {operator.kind === 'estimatePresence' && (
        <Select
          label={t('common:filterBuilder.estimate')}
          hideLabel
          size="sm"
          value={String(condition.value)}
          onChange={(event) => onChange({ ...condition, value: event.target.value })}
          options={[
            { value: 'set', label: 'set' },
            { value: 'empty', label: 'empty' }
          ]}
        />
      )}
      {operator.kind === 'checklist' && (
        <Select
          label={t('common:filterBuilder.checklist')}
          hideLabel
          size="sm"
          value={String(condition.value)}
          onChange={(event) => onChange({ ...condition, value: event.target.value })}
          options={CHECKLIST_VALUES.map((entry) => ({ value: entry, label: entry }))}
        />
      )}
      {operator.kind === 'boolean' && (
        <Select
          label={spec.label}
          hideLabel
          size="sm"
          value={condition.value ? 'yes' : 'no'}
          onChange={(event) => onChange({ ...condition, value: event.target.value === 'yes' })}
          options={[
            { value: 'yes', label: 'yes' },
            { value: 'no', label: 'no' }
          ]}
        />
      )}
    </div>
  )
}

function defaultValueFor(field: TaskFilterField, op: TaskFilterOp): TaskFilterCondition['value'] {
  const spec = opSpec(field, op)
  if (!spec) return ''
  if (spec.kind === 'date' || spec.kind === 'text') return ''
  if (spec.kind === 'number') return 1
  if (spec.kind === 'estimatePresence') return 'set'
  if (spec.kind === 'relativeDate') return spec.relative![0]
  return defaultCondition(field).value
}
