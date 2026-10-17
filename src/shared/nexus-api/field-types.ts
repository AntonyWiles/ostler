/**
 * Custom fields (R2.2, D32): a project's own task fields. Tasks only; never
 * milestones, goals or decisions. A field's type is fixed when it is made.
 */
export type PlanningFieldType = 'text' | 'number' | 'date' | 'choice' | 'choices' | 'checkbox'

export const PLANNING_FIELD_TYPES: readonly PlanningFieldType[] = [
  'text',
  'number',
  'date',
  'choice',
  'choices',
  'checkbox'
]

/** At most this many fields per project (D32). */
export const MAX_PROJECT_FIELDS = 20
/** At most this many options per Choice or Choices field (D32). */
export const MAX_FIELD_OPTIONS = 50
export const MAX_FIELD_NAME_LENGTH = 80
export const MAX_FIELD_OPTION_LENGTH = 80
export const MAX_FIELD_TEXT_LENGTH = 1000

/** One option of a Choice or Choices field. Values hold its id, so a rename touches no value. */
export interface PlanningFieldOption {
  id: string
  name: string
  /** `#rrggbb`, from the shared palette. */
  color: string
}

export interface PlanningFieldDefinition {
  id: string
  projectId: string
  /** The person's own words: never translated. */
  name: string
  type: PlanningFieldType
  /** Choice and Choices only; empty for the other types. */
  options: PlanningFieldOption[]
  /** 0-based place among the project's fields. */
  position: number
  createdAt: number
}

/**
 * A value as stored: text (Text), a number (Number), `YYYY-MM-DD` (Date), an
 * option id (Choice), option ids in the field's order (Choices), or `true`
 * (Checkbox). An empty value is absent, never stored.
 */
export type PlanningFieldValue = string | number | boolean | string[]

/** A task's values, by field id. A field with no value has no key. */
export type PlanningFieldValues = Record<string, PlanningFieldValue>

/** What a write sends, by field id: `null` (or an empty value) clears it. */
export type PlanningFieldValuesInput = Record<string, PlanningFieldValue | null>

/** An option in a create or update: with `id` it is an existing option, without one a new one. */
export interface PlanningFieldOptionInput {
  id?: string
  name: string
  color?: string
}

export interface CreatePlanningFieldInput {
  name: string
  type: PlanningFieldType
  options?: PlanningFieldOptionInput[]
}

/**
 * `options` is the whole new list, in order: an option left out is removed,
 * and its value comes off every task that had it.
 */
export interface UpdatePlanningFieldInput {
  name?: string
  options?: PlanningFieldOptionInput[]
}

/** What deleting a field took away, so Undo can put it back with every value. */
export interface PlanningFieldDeletion {
  field: PlanningFieldDefinition
  values: { workItemId: string; value: PlanningFieldValue }[]
  /** The task types that showed it (N2.7b), so Undo shows it there again. */
  typeIds?: string[]
}
