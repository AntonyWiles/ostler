// ─── People and labels (P5.1) ───────────────────────────────────────────────

/**
 * Someone work can be assigned to. Ostler is single-user (D5): a person is a
 * record, not an account, and people are global, shared by every project.
 * At most one person is Me.
 */
export interface Person {
  id: string
  name: string
  /** Up to three letters; derived from the name unless set. */
  initials: string
  /** `#rrggbb`, from the project palette by default. */
  color: string
  isMe: boolean
  /** Set while archived: their assignments stay, but pickers hide them. */
  archivedAt: number | null
  /**
   * Hours a week this person plans to work (D36), 0 to 168, or null when not
   * set. A planning number, not a promise about anyone.
   */
  weeklyCapacityHours: number | null
  /** Working days as ISO weekdays, 1 Monday to 7 Sunday, ascending; Monday to Friday by default. */
  workingDays: number[]
  createdAt: number
  updatedAt: number
}

export interface CreatePersonInput {
  name: string
  /** Leave out to derive them from the name. */
  initials?: string
  /** Leave out for a stable palette colour. */
  color?: string
  /** Leave out or null for no capacity. */
  weeklyCapacityHours?: number | null
  /** Leave out for Monday to Friday. */
  workingDays?: number[]
}

export interface UpdatePersonInput {
  name?: string
  /** An empty string goes back to initials derived from the name. */
  initials?: string
  color?: string
  /** null clears it. */
  weeklyCapacityHours?: number | null
  workingDays?: number[]
}

/** The most hours a week can hold. */
export const MAX_WEEKLY_CAPACITY_HOURS = 168
/** Monday to Friday, as ISO weekdays. */
export const DEFAULT_WORKING_DAYS: readonly number[] = [1, 2, 3, 4, 5]

/** How a project counts estimates (D22). */
export type EstimateUnit = 'points' | 'hours'
export const ESTIMATE_UNITS: readonly EstimateUnit[] = ['points', 'hours']

/** The largest estimate a task may have, in either unit. */
export const MAX_ESTIMATE = 1000

/** A label used in a project, with its colour (stored, or a stable default). */
export interface PlanningLabel {
  name: string
  color: string
  /** Live and archived tasks that carry it. */
  taskCount: number
  /** False while the colour is the default one rather than chosen. */
  hasColor: boolean
}

/**
 * What deleting a label took away, so the toast's Undo can put it back
 * exactly: the tasks that had it and the colour it had.
 */
export interface PlanningLabelDeletion {
  name: string
  color: string | null
  workItemIds: string[]
}
