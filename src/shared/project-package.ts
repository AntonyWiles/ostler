import type { Result } from './nexus-api/common-types'
import type {
  PlanningGoalStatus,
  PlanningMilestoneStatus,
  PlanningPriority,
  PlanningWorkItemStatus
} from './nexus-api/planning-types'
import type { EstimateUnit } from './nexus-api/people-types'
import type { LibraryAiAccess } from './nexus-api/library-types'
import { isIsoDate, isoDaysBetween, shiftIsoDate } from './dates'
import { normalizeRecurrence, type RecurrenceRule } from './recurrence'

/**
 * The project package (data-model.md, "Project package format"): one
 * versioned JSON format for templates, the sample project, and P6.1's export
 * and import, so there is one serializer (`ProjectPackageService`) and one
 * parser (here). References (`ref`, `*Ref`) are local to the file and become
 * new ids on creation. Dates are `YYYY-MM-DD`, or relative to the day the
 * package is used: `+14d`, `-3d`, `+2w`.
 */

export const PROJECT_PACKAGE_FORMAT = 'nexus-project-package'
export const PROJECT_PACKAGE_VERSION = 1
export const MAX_PACKAGE_TASKS = 2000
/** Of JSON text, the whole package. */
export const MAX_PACKAGE_TEXT = 1_000_000

/** The icons a template may show (the renderer maps each to its glyph). */
export const TEMPLATE_ICONS = [
  'file',
  'code',
  'globe',
  'megaphone',
  'calendar',
  'pen',
  'rocket',
  'home',
  'book',
  'sparkles'
] as const
export type TemplateIcon = (typeof TEMPLATE_ICONS)[number]

/** A calendar day, or a day relative to the one the package is used on. */
export type PackageDate = string

export interface PackageRecurrence {
  rule: RecurrenceRule
  endsOn: PackageDate | null
  remaining: number | null
}

export interface PackagePerson {
  ref: string
  name: string
  initials: string
  color: string | null
}

export interface PackageLabel {
  name: string
  color: string
}

export interface PackageGoal {
  ref: string
  title: string
  outcome: string
  status: PlanningGoalStatus
}

export interface PackageMilestone {
  ref: string
  goalRef: string | null
  name: string
  outcome: string
  targetDate: PackageDate | null
  successCriteria: string[]
  status: PlanningMilestoneStatus
}

export interface PackageChecklistItem {
  text: string
  checked: boolean
}

export interface PackageTask {
  ref: string
  milestoneRef: string | null
  parentRef: string | null
  title: string
  description: string
  status: PlanningWorkItemStatus
  priority: PlanningPriority
  labels: string[]
  checklist: PackageChecklistItem[]
  assigneeRef: string | null
  startDate: PackageDate | null
  dueDate: PackageDate | null
  estimate: number | null
  dependsOnRefs: string[]
  recurrence: PackageRecurrence | null
}

export interface PackageDecision {
  title: string
  context: string
  decision: string
  alternatives: string
  consequences: string
  date: PackageDate | null
  taskRefs: string[]
}

export interface PackageComment {
  taskRef: string
  authorRef: string | null
  body: string
}

export type PackageLibraryKind = 'brief' | 'guide' | 'note' | 'link' | 'document' | 'image'

/** The kinds that are text in the package itself; documents and images are files beside it. */
export const PACKAGE_TEXT_KINDS: readonly PackageLibraryKind[] = ['brief', 'guide', 'note', 'link']

export interface PackageLibraryItem {
  kind: PackageLibraryKind
  title: string
  summary: string
  body: string
  url: string | null
  aiAccess: LibraryAiAccess | null
  tags: string[]
  /**
   * A document's or image's file, relative to the package's folder:
   * `library/<name>` (P6.1's full export). Null for text kinds.
   */
  file: string | null
}

/** A file path inside an export's `library/` folder: one plain name, no folders. */
// eslint-disable-next-line no-control-regex
const LIBRARY_FILE = /^library\/(?!\.{1,2}$)[^\\/:*?"<>|\u0000-\u001f]{1,200}$/

/** What a template shows in the picker beside its name (`project.name`). */
export interface PackageTemplateInfo {
  description: string
  icon: TemplateIcon
}

/** Version 1, with every optional field filled in by `validateProjectPackage`. */
export interface ProjectPackage {
  format: typeof PROJECT_PACKAGE_FORMAT
  version: 1
  exportedAt: string | null
  app: { name: string; version: string } | null
  template: PackageTemplateInfo | null
  project: { name: string; color: string | null; estimateUnit: EstimateUnit }
  people: PackagePerson[]
  labels: PackageLabel[]
  goals: PackageGoal[]
  milestones: PackageMilestone[]
  tasks: PackageTask[]
  decisions: PackageDecision[]
  comments: PackageComment[]
  library: PackageLibraryItem[]
}

/** What the template picker shows: counts and the first few tasks. */
export interface ProjectPackageSummary {
  milestoneCount: number
  taskCount: number
  firstTasks: string[]
}

// ─── Relative dates ─────────────────────────────────────────────────────────

const RELATIVE_DATE = /^([+-])(\d{1,4})([dw])$/

export function isRelativeDate(value: unknown): value is string {
  return typeof value === 'string' && RELATIVE_DATE.test(value)
}

/** A package date as a calendar day: relative ones counted from `today`. */
export function resolvePackageDate(value: PackageDate | null, today: string): string | null {
  if (value === null) return null
  const match = RELATIVE_DATE.exec(value)
  if (!match) return value
  const amount = Number(match[2]) * (match[3] === 'w' ? 7 : 1)
  return shiftIsoDate(today, match[1] === '-' ? -amount : amount)
}

/** A calendar day as an offset from `today`, in days: `+14d`, `-3d`, `+0d`. */
export function relativePackageDate(value: string | null, today: string): PackageDate | null {
  if (value === null) return null
  const days = isoDaysBetween(today, value)
  return `${days < 0 ? '-' : '+'}${Math.abs(days)}d`
}

export function summarizeProjectPackage(
  pkg: ProjectPackage,
  firstCount = 5
): ProjectPackageSummary {
  return {
    milestoneCount: pkg.milestones.length,
    taskCount: pkg.tasks.length,
    firstTasks: pkg.tasks
      .filter((task) => task.parentRef === null)
      .slice(0, firstCount)
      .map((task) => task.title)
  }
}

// ─── Validation ─────────────────────────────────────────────────────────────

const GOAL_STATUSES: PlanningGoalStatus[] = ['active', 'achieved', 'archived']
const MILESTONE_STATUSES: PlanningMilestoneStatus[] = ['planned', 'active', 'complete', 'archived']
const TASK_STATUSES: PlanningWorkItemStatus[] = [
  'backlog',
  'ready',
  'active',
  'blocked',
  'review',
  'done'
]
const PRIORITIES: PlanningPriority[] = ['low', 'medium', 'high', 'critical']
const LIBRARY_KINDS: PackageLibraryKind[] = ['brief', 'guide', 'note', 'link', 'document', 'image']
const AI_ACCESS: LibraryAiAccess[] = ['always', 'when-selected', 'human-only']
const ESTIMATE_UNITS: EstimateUnit[] = ['points', 'hours']
const HEX = /^#[0-9a-f]{6}$/i
const REF = /^[A-Za-z0-9_-]{1,40}$/

/** Thrown inside the validator only; `validateProjectPackage` turns it into a Result. */
class PackageError extends Error {}

type Json = Record<string, unknown>

function fail(message: string): never {
  throw new PackageError(message)
}

function describe(value: unknown): string {
  if (typeof value === 'string') return `'${value.length > 40 ? `${value.slice(0, 40)}…` : value}'`
  return JSON.stringify(value) ?? String(value)
}

function record(value: unknown, path: string): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${path} must be an object`)
  return value as Json
}

/** Refuses any field the format does not have, and any required one missing. */
function fields(value: Json, path: string, required: string[], optional: string[]): void {
  const known = new Set([...required, ...optional])
  for (const key of Object.keys(value)) {
    if (!known.has(key)) fail(`${path}.${key} is not a field this format has`)
  }
  for (const key of required) {
    if (value[key] === undefined) fail(`${path}.${key} is missing`)
  }
}

function text(value: unknown, path: string, max: number, required = false): string {
  if (value === undefined || value === null) {
    if (required) fail(`${path} is missing`)
    return ''
  }
  if (typeof value !== 'string') fail(`${path} must be text`)
  const trimmed = value.trim()
  if (required && !trimmed) fail(`${path} must not be empty`)
  if (value.length > max) fail(`${path} is longer than ${max} characters`)
  return required ? trimmed : value
}

function list(value: unknown, path: string, max: number): unknown[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail(`${path} must be a list`)
  if (value.length > max) fail(`${path} has more than ${max} entries`)
  return value
}

function textList(value: unknown, path: string, maxItems: number, maxLength: number): string[] {
  return list(value, path, maxItems).map((item, index) =>
    text(item, `${path}[${index}]`, maxLength, true)
  )
}

function oneOf<T extends string>(value: unknown, allowed: T[], path: string, fallback: T): T {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string' || !allowed.includes(value as T))
    fail(`${path} ${describe(value)} is not one of ${allowed.join(', ')}`)
  return value as T
}

function color(value: unknown, path: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || !HEX.test(value))
    fail(`${path} ${describe(value)} must be a colour like #3b82f6`)
  return value.toLowerCase()
}

function date(value: unknown, path: string): PackageDate | null {
  if (value === undefined || value === null || value === '') return null
  if (isRelativeDate(value) || isIsoDate(value)) return value
  fail(`${path} ${describe(value)} must be a date like 2026-10-20, or relative like +14d or +2w`)
}

function ref(value: unknown, path: string): string {
  if (typeof value !== 'string' || !REF.test(value))
    fail(`${path} ${describe(value)} must be a short reference of letters, digits, - or _`)
  return value
}

function optionalRef(value: unknown, path: string): string | null {
  return value === undefined || value === null ? null : ref(value, path)
}

/** Refuses a ref used twice in one list. */
function uniqueRefs(items: { ref: string }[], path: string): Set<string> {
  const seen = new Set<string>()
  items.forEach((item, index) => {
    if (seen.has(item.ref)) fail(`${path}[${index}].ref '${item.ref}' is used twice`)
    seen.add(item.ref)
  })
  return seen
}

function resolves(value: string | null, known: Set<string>, path: string, what: string): void {
  if (value !== null && !known.has(value)) fail(`${path} '${value}' does not match any ${what}`)
}

function parsePerson(value: unknown, path: string): PackagePerson {
  const input = record(value, path)
  fields(input, path, ['ref', 'name'], ['initials', 'color'])
  const initials = text(input.initials, `${path}.initials`, 3)
  return {
    ref: ref(input.ref, `${path}.ref`),
    name: text(input.name, `${path}.name`, 80, true),
    initials: initials.trim().toUpperCase(),
    color: color(input.color, `${path}.color`)
  }
}

function parseLabel(value: unknown, path: string): PackageLabel {
  const input = record(value, path)
  fields(input, path, ['name', 'color'], [])
  return {
    name: text(input.name, `${path}.name`, 80, true),
    color: color(input.color, `${path}.color`) ?? fail(`${path}.color is missing`)
  }
}

function parseGoal(value: unknown, path: string): PackageGoal {
  const input = record(value, path)
  fields(input, path, ['ref', 'title'], ['outcome', 'status'])
  return {
    ref: ref(input.ref, `${path}.ref`),
    title: text(input.title, `${path}.title`, 160, true),
    outcome: text(input.outcome, `${path}.outcome`, 4000),
    status: oneOf(input.status, GOAL_STATUSES, `${path}.status`, 'active')
  }
}

function parseMilestone(value: unknown, path: string): PackageMilestone {
  const input = record(value, path)
  fields(
    input,
    path,
    ['ref', 'name'],
    ['goalRef', 'outcome', 'targetDate', 'successCriteria', 'status']
  )
  return {
    ref: ref(input.ref, `${path}.ref`),
    goalRef: optionalRef(input.goalRef, `${path}.goalRef`),
    name: text(input.name, `${path}.name`, 160, true),
    outcome: text(input.outcome, `${path}.outcome`, 4000),
    targetDate: date(input.targetDate, `${path}.targetDate`),
    successCriteria: textList(input.successCriteria, `${path}.successCriteria`, 25, 500),
    status: oneOf(input.status, MILESTONE_STATUSES, `${path}.status`, 'planned')
  }
}

function parseRecurrence(value: unknown, path: string): PackageRecurrence | null {
  if (value === undefined || value === null) return null
  const input = record(value, path)
  fields(input, path, ['rule'], ['endsOn', 'remaining'])
  const endsOn = date(input.endsOn, `${path}.endsOn`)
  try {
    // The one rule checker; a relative end date is checked as a placeholder day.
    const settings = normalizeRecurrence({
      rule: input.rule,
      endsOn: endsOn === null ? null : isRelativeDate(endsOn) ? '2000-01-01' : endsOn,
      remaining: input.remaining ?? null
    })
    return { rule: settings.rule, endsOn, remaining: settings.remaining }
  } catch (error) {
    return fail(`${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function parseTask(value: unknown, path: string): PackageTask {
  const input = record(value, path)
  fields(
    input,
    path,
    ['ref', 'title'],
    [
      'milestoneRef',
      'parentRef',
      'description',
      'status',
      'priority',
      'labels',
      'checklist',
      'assigneeRef',
      'startDate',
      'dueDate',
      'estimate',
      'dependsOnRefs',
      'recurrence'
    ]
  )
  const checklist = list(input.checklist, `${path}.checklist`, 30).map((entry, index) => {
    const itemPath = `${path}.checklist[${index}]`
    const item = record(entry, itemPath)
    fields(item, itemPath, ['text'], ['checked'])
    if (item.checked !== undefined && typeof item.checked !== 'boolean')
      fail(`${itemPath}.checked must be true or false`)
    return { text: text(item.text, `${itemPath}.text`, 500, true), checked: item.checked === true }
  })
  const seen = new Set<string>()
  checklist.forEach((item, index) => {
    if (seen.has(item.text)) fail(`${path}.checklist[${index}].text '${item.text}' is listed twice`)
    seen.add(item.text)
  })
  let estimate: number | null = null
  if (input.estimate !== undefined && input.estimate !== null) {
    if (typeof input.estimate !== 'number' || !Number.isFinite(input.estimate))
      fail(`${path}.estimate must be a number`)
    if (input.estimate < 0 || input.estimate > 1000) fail(`${path}.estimate must be from 0 to 1000`)
    estimate = input.estimate
  }
  return {
    ref: ref(input.ref, `${path}.ref`),
    milestoneRef: optionalRef(input.milestoneRef, `${path}.milestoneRef`),
    parentRef: optionalRef(input.parentRef, `${path}.parentRef`),
    title: text(input.title, `${path}.title`, 200, true),
    description: text(input.description, `${path}.description`, 8000),
    status: oneOf(input.status, TASK_STATUSES, `${path}.status`, 'backlog'),
    priority: oneOf(input.priority, PRIORITIES, `${path}.priority`, 'medium'),
    labels: [...new Set(textList(input.labels, `${path}.labels`, 20, 80))],
    checklist,
    assigneeRef: optionalRef(input.assigneeRef, `${path}.assigneeRef`),
    startDate: date(input.startDate, `${path}.startDate`),
    dueDate: date(input.dueDate, `${path}.dueDate`),
    estimate,
    dependsOnRefs: [
      ...new Set(
        list(input.dependsOnRefs, `${path}.dependsOnRefs`, 100).map((entry, index) =>
          ref(entry, `${path}.dependsOnRefs[${index}]`)
        )
      )
    ],
    recurrence: parseRecurrence(input.recurrence, `${path}.recurrence`)
  }
}

function parseDecision(value: unknown, path: string): PackageDecision {
  const input = record(value, path)
  fields(
    input,
    path,
    ['title', 'decision'],
    ['context', 'alternatives', 'consequences', 'date', 'taskRefs']
  )
  return {
    title: text(input.title, `${path}.title`, 200, true),
    context: text(input.context, `${path}.context`, 8000),
    decision: text(input.decision, `${path}.decision`, 8000, true),
    alternatives: text(input.alternatives, `${path}.alternatives`, 8000),
    consequences: text(input.consequences, `${path}.consequences`, 8000),
    date: date(input.date, `${path}.date`),
    taskRefs: list(input.taskRefs, `${path}.taskRefs`, 100).map((entry, index) =>
      ref(entry, `${path}.taskRefs[${index}]`)
    )
  }
}

function parseComment(value: unknown, path: string): PackageComment {
  const input = record(value, path)
  fields(input, path, ['taskRef', 'body'], ['authorRef'])
  return {
    taskRef: ref(input.taskRef, `${path}.taskRef`),
    authorRef: optionalRef(input.authorRef, `${path}.authorRef`),
    body: text(input.body, `${path}.body`, 10000, true)
  }
}

function parseLibraryItem(value: unknown, path: string): PackageLibraryItem {
  const input = record(value, path)
  fields(input, path, ['kind', 'title'], ['summary', 'body', 'url', 'aiAccess', 'tags', 'file'])
  const kind = oneOf(input.kind, LIBRARY_KINDS, `${path}.kind`, 'note')
  const url = text(input.url, `${path}.url`, 2000)
  if (kind === 'link' && !url) fail(`${path}.url is missing: a link needs one`)
  const isFile = !PACKAGE_TEXT_KINDS.includes(kind)
  const file = text(input.file, `${path}.file`, 300)
  if (isFile && !file) fail(`${path}.file is missing: a ${kind} needs one`)
  if (!isFile && file) fail(`${path}.file is only for documents and images`)
  if (isFile && !LIBRARY_FILE.test(file))
    fail(`${path}.file ${describe(file)} must be a file name inside library/`)
  return {
    kind,
    title: text(input.title, `${path}.title`, 200, true),
    summary: text(input.summary, `${path}.summary`, 2000),
    body: text(input.body, `${path}.body`, 200_000),
    url: kind === 'link' ? url : null,
    aiAccess:
      input.aiAccess === undefined || input.aiAccess === null
        ? null
        : oneOf(input.aiAccess, AI_ACCESS, `${path}.aiAccess`, 'always'),
    tags: textList(input.tags, `${path}.tags`, 20, 40),
    file: isFile ? file : null
  }
}

/**
 * The refs a task names, wherever a batch of new records is described by
 * refs: a project package's tasks, or the automation API's `split` items.
 * One implementation of refs, so both refuse the same mistakes in the same words.
 */
export interface RefTask {
  ref: string
  milestoneRef: string | null
  parentRef: string | null
  dependsOnRefs: string[]
}

/** How a batch names its tasks in error messages. */
export interface RefNames {
  /** The path of the task at this index, such as `tasks[3]`. */
  pathOf(index: number): string
  /** The field that lists a task's dependencies, such as `dependsOnRefs`. */
  dependencyField: string
}

/** A short reference of letters, digits, - or _. */
export function isRef(value: unknown): value is string {
  return typeof value === 'string' && REF.test(value)
}

/** Throws a PackageError naming the first task in a loop. */
function refuseCycles<T extends RefTask>(
  tasks: T[],
  edges: (task: T) => string[],
  what: string,
  names: RefNames
) {
  const byRef = new Map(tasks.map((task, index) => [task.ref, { task, index }]))
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (refValue: string): void => {
    const mark = state.get(refValue)
    if (mark === 'done') return
    const entry = byRef.get(refValue)!
    if (mark === 'visiting')
      fail(`${names.pathOf(entry.index)} '${refValue}' is part of a ${what} loop`)
    state.set(refValue, 'visiting')
    for (const next of edges(entry.task)) visit(next)
    state.set(refValue, 'done')
  }
  for (const task of tasks) visit(task.ref)
}

/**
 * Every milestone, parent and dependency ref a task names resolves; no task
 * is its own parent or dependency; a subtask depends only on its siblings;
 * there are no dependency or subtask loops; and nothing nests more than three
 * levels deep. Task refs must already be unique. Throws a PackageError.
 */
function checkTaskRefs(tasks: RefTask[], milestoneRefs: Set<string>, names: RefNames): void {
  const taskRefs = new Set(tasks.map((task) => task.ref))
  const byRef = new Map(tasks.map((task) => [task.ref, task]))
  const dependencyField = names.dependencyField
  tasks.forEach((task, i) => {
    const path = names.pathOf(i)
    resolves(task.milestoneRef, milestoneRefs, `${path}.milestoneRef`, 'milestone')
    resolves(task.parentRef, taskRefs, `${path}.parentRef`, 'task')
    if (task.parentRef === task.ref) fail(`${path}.parentRef '${task.ref}' is the task itself`)
    task.dependsOnRefs.forEach((dependency, d) => {
      const depPath = `${path}.${dependencyField}[${d}]`
      resolves(dependency, taskRefs, depPath, 'task')
      if (dependency === task.ref) fail(`${depPath} '${dependency}' is the task itself`)
      if (task.parentRef !== null) {
        if (dependency === task.parentRef)
          fail(`${depPath} '${dependency}' is the subtask's own parent`)
        if (byRef.get(dependency)!.parentRef !== task.parentRef)
          fail(`${depPath} '${dependency}' must be a subtask of the same parent`)
      }
    })
  })
  refuseCycles(tasks, (task) => task.dependsOnRefs, 'dependency', names)
  refuseCycles(tasks, (task) => (task.parentRef ? [task.parentRef] : []), 'subtask', names)
  tasks.forEach((task, i) => {
    let depth = 1
    for (let parent = task.parentRef; parent; parent = byRef.get(parent)!.parentRef) depth++
    if (depth > 4) fail(`${names.pathOf(i)} is nested more than three levels under other tasks`)
  })
}

/**
 * The ref checks of a package's tasks, for any other batch described by refs
 * (the automation API's `split`). Refs must be unique across `tasks` and
 * `milestoneRefs` already.
 */
export function validateTaskRefs(
  tasks: RefTask[],
  milestoneRefs: Set<string>,
  names: RefNames
): Result<null> {
  try {
    checkTaskRefs(tasks, milestoneRefs, names)
    return { ok: true, value: null }
  } catch (error) {
    if (error instanceof PackageError) return { ok: false, error: error.message }
    throw error
  }
}

function parsePackage(json: unknown): ProjectPackage {
  const root = record(json, 'The package')
  let size = 0
  try {
    size = JSON.stringify(root).length
  } catch {
    fail('The package is not plain JSON')
  }
  if (size > MAX_PACKAGE_TEXT)
    fail('The package is larger than the 1 MB of text a package may hold')
  fields(
    root,
    'package',
    ['format', 'version', 'project'],
    [
      'exportedAt',
      'app',
      'template',
      'people',
      'labels',
      'goals',
      'milestones',
      'tasks',
      'decisions',
      'comments',
      'library'
    ]
  )
  if (root.format !== PROJECT_PACKAGE_FORMAT)
    fail(`package.format must be '${PROJECT_PACKAGE_FORMAT}'`)
  if (root.version !== PROJECT_PACKAGE_VERSION)
    fail(
      `package.version ${describe(root.version)} is not supported: this version of the app reads version ${PROJECT_PACKAGE_VERSION}`
    )

  let app: ProjectPackage['app'] = null
  if (root.app !== undefined && root.app !== null) {
    const input = record(root.app, 'package.app')
    fields(input, 'package.app', ['name', 'version'], [])
    app = {
      name: text(input.name, 'package.app.name', 80, true),
      version: text(input.version, 'package.app.version', 40, true)
    }
  }
  let template: PackageTemplateInfo | null = null
  if (root.template !== undefined && root.template !== null) {
    const input = record(root.template, 'package.template')
    fields(input, 'package.template', ['description', 'icon'], [])
    template = {
      description: text(input.description, 'package.template.description', 200, true),
      icon: oneOf(input.icon, [...TEMPLATE_ICONS], 'package.template.icon', 'file')
    }
  }
  const projectInput = record(root.project, 'package.project')
  fields(projectInput, 'package.project', ['name'], ['color', 'estimateUnit'])
  const project = {
    name: text(projectInput.name, 'package.project.name', 80, true),
    color: color(projectInput.color, 'package.project.color'),
    estimateUnit: oneOf(
      projectInput.estimateUnit,
      ESTIMATE_UNITS,
      'package.project.estimateUnit',
      'points'
    )
  }

  const people = list(root.people, 'people', 500).map((item, i) =>
    parsePerson(item, `people[${i}]`)
  )
  const labels = list(root.labels, 'labels', 500).map((item, i) => parseLabel(item, `labels[${i}]`))
  const goals = list(root.goals, 'goals', 500).map((item, i) => parseGoal(item, `goals[${i}]`))
  const milestones = list(root.milestones, 'milestones', 500).map((item, i) =>
    parseMilestone(item, `milestones[${i}]`)
  )
  const taskList = list(root.tasks, 'tasks', Infinity)
  if (taskList.length > MAX_PACKAGE_TASKS)
    fail(
      `The package has ${taskList.length} tasks; a package may hold at most ${MAX_PACKAGE_TASKS}`
    )
  const tasks = taskList.map((item, i) => parseTask(item, `tasks[${i}]`))
  const decisions = list(root.decisions, 'decisions', 2000).map((item, i) =>
    parseDecision(item, `decisions[${i}]`)
  )
  const comments = list(root.comments, 'comments', 20000).map((item, i) =>
    parseComment(item, `comments[${i}]`)
  )
  const library = list(root.library, 'library', 500).map((item, i) =>
    parseLibraryItem(item, `library[${i}]`)
  )

  const labelNames = new Set<string>()
  labels.forEach((label, index) => {
    if (labelNames.has(label.name)) fail(`labels[${index}].name '${label.name}' is listed twice`)
    labelNames.add(label.name)
  })

  // Every ref resolves.
  const personRefs = uniqueRefs(people, 'people')
  const goalRefs = uniqueRefs(goals, 'goals')
  const milestoneRefs = uniqueRefs(milestones, 'milestones')
  const taskRefs = uniqueRefs(tasks, 'tasks')
  milestones.forEach((milestone, i) =>
    resolves(milestone.goalRef, goalRefs, `milestones[${i}].goalRef`, 'goal')
  )
  const packageNames: RefNames = {
    pathOf: (index) => `tasks[${index}]`,
    dependencyField: 'dependsOnRefs'
  }
  checkTaskRefs(tasks, milestoneRefs, packageNames)
  tasks.forEach((task, i) => {
    const path = `tasks[${i}]`
    resolves(task.assigneeRef, personRefs, `${path}.assigneeRef`, 'person')
    if (task.recurrence && task.dueDate === null)
      fail(`${path}.recurrence needs the task to have a dueDate`)
  })
  decisions.forEach((decision, i) =>
    decision.taskRefs.forEach((taskRef, t) =>
      resolves(taskRef, taskRefs, `decisions[${i}].taskRefs[${t}]`, 'task')
    )
  )
  comments.forEach((comment, i) => {
    resolves(comment.taskRef, taskRefs, `comments[${i}].taskRef`, 'task')
    resolves(comment.authorRef, personRefs, `comments[${i}].authorRef`, 'person')
  })

  return {
    format: PROJECT_PACKAGE_FORMAT,
    version: 1,
    exportedAt:
      root.exportedAt === undefined || root.exportedAt === null
        ? null
        : text(root.exportedAt, 'package.exportedAt', 40),
    app,
    template,
    project,
    people,
    labels,
    goals,
    milestones,
    tasks,
    decisions,
    comments,
    library
  }
}

/**
 * Checks a package strictly and returns it with every optional field filled
 * in, or an error in plain words that gives the path:
 * "tasks[12].milestoneRef 'm9' does not match any milestone".
 */
export function validateProjectPackage(json: unknown): Result<ProjectPackage> {
  try {
    return { ok: true, value: parsePackage(json) }
  } catch (error) {
    if (error instanceof PackageError) return { ok: false, error: error.message }
    throw error
  }
}

/** Order in which tasks can be created: parents and dependencies first. */
export function packageCreationOrder<T extends RefTask>(tasks: T[]): T[] {
  const byRef = new Map(tasks.map((task) => [task.ref, task]))
  const done = new Set<string>()
  const order: T[] = []
  const visit = (task: T): void => {
    if (done.has(task.ref)) return
    done.add(task.ref)
    if (task.parentRef) visit(byRef.get(task.parentRef)!)
    for (const dependency of task.dependsOnRefs) visit(byRef.get(dependency)!)
    order.push(task)
  }
  tasks.forEach(visit)
  return order
}
