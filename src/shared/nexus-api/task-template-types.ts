import type { PlanningFieldValues } from './field-types'
import type {
  CreatePlanningWorkItemInput,
  PlanningPriority,
  PlanningWorkItem
} from './planning-types'

// ─── Task templates (N2.1, N16) ─────────────────────────────────────────────

export const MAX_TASK_TEMPLATE_NAME_LENGTH = 80
/** Subtasks a template holds, one level deep. */
export const MAX_TASK_TEMPLATE_SUBTASKS = 30
/** Templates one project may have, and templates for every project. */
export const MAX_TASK_TEMPLATES = 200

/** A subtask a template makes: its title, description and checklist. */
export interface TaskTemplateSubtask {
  title: string
  description: string
  checklist: string[]
}

/**
 * What a task template holds (N16). Dates are days after the day the
 * template is used, in the project package's relative form (`+3d`, `+2w`),
 * never calendar days. The assignee is a person id and the custom field
 * values are by field id: what no longer applies when it is used is
 * dropped and reported, never refused. Comments, activity, attachments,
 * dependencies and agent links never travel.
 */
/**
 * A checklist item's due date (relative, like the task's) and person in a
 * template (N2.2), by the item's text.
 */
export interface TaskTemplateChecklistDetail {
  text: string
  dueDate: string | null
  assigneeId: string | null
}

export interface TaskTemplateBody {
  title: string
  description: string
  checklist: string[]
  /** Items with a due date or person (N2.2); absent when none has. */
  checklistDetails?: TaskTemplateChecklistDetail[]
  labels: string[]
  priority: PlanningPriority
  estimate: number | null
  assigneeId: string | null
  fieldValues: PlanningFieldValues
  startDate: string | null
  dueDate: string | null
  subtasks: TaskTemplateSubtask[]
}

export interface TaskTemplate {
  id: string
  /** The project it belongs to, or null for every project. */
  projectId: string | null
  name: string
  body: TaskTemplateBody
  createdAt: number
  updatedAt: number
}

export interface SaveTaskTemplateInput {
  name: string
  /** The project it belongs to, or null for every project. */
  projectId: string | null
  body: unknown
  /** Replace the template of the same name and scope; without it, a clash is refused. */
  replace?: boolean
}

export interface SaveTaskTemplateFromWorkItemInput {
  /** Defaults to the task's title. */
  name?: string
  /** "This project" (the task's) or "Every project". */
  scope: 'project' | 'every'
  /** Keep the start and due dates, as days after the day it is saved. */
  keepDates?: boolean
  replace?: boolean
}

export interface UpdateTaskTemplateInput {
  name?: string
  /** A project's id, or null for every project. */
  projectId?: string | null
  body?: unknown
}

/**
 * What the person may set on top of a template when it is used: anything
 * given here wins over the template (New task's form, quick add's line).
 */
export type TaskTemplateOverrides = Partial<
  Pick<
    CreatePlanningWorkItemInput,
    | 'title'
    | 'description'
    | 'status'
    | 'priority'
    | 'labels'
    | 'acceptanceCriteria'
    | 'milestoneId'
    | 'iterationId'
    | 'typeId'
    | 'assigneeId'
    | 'startDate'
    | 'targetDate'
    | 'estimate'
    | 'dependencyIds'
    | 'dependencyLinks'
    | 'fieldValues'
    | 'autoQueue'
  >
>

/** What a template held that this project could not take. */
export interface TaskTemplateDropped {
  /** The assignee is no longer one of the people. */
  assignee: boolean
  /** Custom fields this project does not have, or values they no longer take. */
  fieldCount: number
}

export interface TaskTemplateUse {
  workItem: PlanningWorkItem
  subtasks: PlanningWorkItem[]
  dropped: TaskTemplateDropped
}

/** What deleting a template returns; restoring takes it back. */
export interface TaskTemplateDeletion {
  template: TaskTemplate
  /** The task types that started from it (N2.7b), so Undo names it there again. */
  typeIds?: string[]
}
