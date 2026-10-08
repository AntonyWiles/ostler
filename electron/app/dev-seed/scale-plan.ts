import type { PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'

/**
 * What `npm run seed:scale` creates (P9.1): a deterministic plan, so every
 * seeded data folder holds the same shape and perf numbers compare across
 * runs. Pure: `seed-scale.ts` writes the plan through the services.
 *
 * The brief asks for 5,000 tasks, a Board of 500 cards and a List of 5,000
 * rows. One project cannot be both, so the List project holds 5,000 tasks,
 * the Board project 500, and the other 48 projects a few each (`perf.json`
 * and `docs/performance.md` say which project each measure opens).
 */

export const SCALE = {
  projects: 50,
  /** Projects with a scratch Git folder. */
  projectsWithFolders: 5,
  listProjectTasks: 5_000,
  boardProjectTasks: 500,
  otherProjectTasks: 20,
  statusChanges: 20_000,
  historyDays: 180,
  comments: 3_000,
  libraryItems: 300,
  savedViews: 40,
  people: 12,
  milestonesPerProject: 3
} as const

export const LIST_PROJECT_NAME = 'Scale list (5,000 tasks)'
export const BOARD_PROJECT_NAME = 'Scale board (500 tasks)'

const STATUSES: PlanningWorkItemStatus[] = [
  'backlog',
  'ready',
  'active',
  'blocked',
  'review',
  'done'
]
const PRIORITIES: PlanningPriority[] = ['low', 'medium', 'high', 'critical']
export const LABELS = [
  'design',
  'backend',
  'frontend',
  'research',
  'bug',
  'docs',
  'ops',
  'finance',
  'legal',
  'marketing',
  'hiring',
  'urgent'
]
const VERBS = ['Draft', 'Review', 'Plan', 'Fix', 'Write', 'Check', 'Prepare', 'Update', 'Test']
const NOUNS = [
  'the budget report',
  'onboarding guide',
  'release notes',
  'supplier contract',
  'login page',
  'quarterly plan',
  'customer survey',
  'invoice export',
  'site map',
  'press kit',
  'data backup',
  'hiring brief'
]
const WORDS =
  'agreed with the team that we should move this along after the review and check the numbers again before Friday because the last draft missed a few details'.split(
    ' '
  )

/** A small seeded random number generator (mulberry32), so plans repeat. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface PlannedTask {
  /** Index within its project; dependencies and parents point at earlier ones. */
  index: number
  title: string
  description: string
  priority: PlanningPriority
  labels: string[]
  checklist: string[]
  /** How many checklist items are ticked. */
  checked: number
  /** Index into the plan's people, or null for nobody. */
  assignee: number | null
  /** Days from today; null for no date. */
  startOffset: number | null
  dueOffset: number | null
  milestone: number | null
  dependsOn: number[]
  parent: number | null
  /** The statuses it moves through after its first, oldest first. */
  path: PlanningWorkItemStatus[]
  firstStatus: PlanningWorkItemStatus
}

export interface PlannedProject {
  name: string
  withFolder: boolean
  tasks: PlannedTask[]
}

export interface ScalePlan {
  people: string[]
  projects: PlannedProject[]
  /** [project index, task index, body]. */
  comments: Array<[number, number, string]>
  /** [project index, title, body]. */
  libraryItems: Array<[number, string, string]>
  /** [project index, name, view type, query]. */
  savedViews: Array<[number, string, 'board' | 'list' | 'calendar' | 'timeline', string]>
}

function pick<T>(random: () => number, list: readonly T[]): T {
  return list[Math.floor(random() * list.length)]
}

function sentence(random: () => number, words: number): string {
  const out: string[] = []
  for (let index = 0; index < words; index += 1) out.push(pick(random, WORDS))
  const text = out.join(' ')
  return `${text[0].toUpperCase()}${text.slice(1)}.`
}

function taskCount(projectIndex: number): number {
  if (projectIndex === 0) return SCALE.listProjectTasks
  if (projectIndex === 1) return SCALE.boardProjectTasks
  return SCALE.otherProjectTasks
}

function projectName(projectIndex: number): string {
  if (projectIndex === 0) return LIST_PROJECT_NAME
  if (projectIndex === 1) return BOARD_PROJECT_NAME
  return `Scale project ${String(projectIndex + 1).padStart(2, '0')}`
}

/** Builds the whole plan from one seed. */
export function buildScalePlan(seed = 9_1): ScalePlan {
  const random = seededRandom(seed)
  const people = Array.from({ length: SCALE.people }, (_, index) => `Person ${index + 1}`)
  const projects: PlannedProject[] = []
  for (let projectIndex = 0; projectIndex < SCALE.projects; projectIndex += 1) {
    const count = taskCount(projectIndex)
    const tasks: PlannedTask[] = []
    for (let index = 0; index < count; index += 1) {
      const checklistLength = random() < 0.4 ? 1 + Math.floor(random() * 4) : 0
      const checklist = Array.from(
        { length: checklistLength },
        (_, item) => `Step ${item + 1}: ${pick(random, VERBS).toLowerCase()} ${pick(random, NOUNS)}`
      )
      // Subtasks hang off an earlier task that is not itself a subtask.
      let parent: number | null = null
      if (index > 10 && random() < 0.1) {
        const candidate = Math.floor(random() * index)
        if (tasks[candidate].parent === null) parent = candidate
      }
      // Dependencies link top-level tasks only (a subtask may depend only on
      // its siblings, which this plan leaves alone).
      const dependsOn: number[] = []
      if (parent === null && index > 5 && random() < 0.15) {
        for (let tries = 0; tries < (random() < 0.3 ? 2 : 1); tries += 1) {
          const candidate = Math.floor(random() * index)
          if (tasks[candidate].parent === null && !dependsOn.includes(candidate))
            dependsOn.push(candidate)
        }
      }
      const hasDates = random() < 0.7
      const startOffset = hasDates ? Math.floor(random() * 180) - 120 : null
      tasks.push({
        index,
        title: `${pick(random, VERBS)} ${pick(random, NOUNS)} #${index + 1}`,
        description: random() < 0.5 ? sentence(random, 12 + Math.floor(random() * 30)) : '',
        priority: pick(random, PRIORITIES),
        labels: random() < 0.6 ? [pick(random, LABELS)] : [],
        checklist,
        checked: Math.floor(random() * (checklistLength + 1)),
        assignee: random() < 0.75 ? Math.floor(random() * SCALE.people) : null,
        startOffset,
        dueOffset: startOffset === null ? null : startOffset + 1 + Math.floor(random() * 30),
        milestone: random() < 0.6 ? Math.floor(random() * SCALE.milestonesPerProject) : null,
        dependsOn,
        parent,
        path: [],
        firstStatus: 'backlog'
      })
    }
    projects.push({
      name: projectName(projectIndex),
      withFolder: projectIndex >= 2 && projectIndex < 2 + SCALE.projectsWithFolders,
      tasks
    })
  }

  // Status changes, spread over every task in proportion: each task walks
  // forward through the statuses (with the odd step back), so lead and cycle
  // times come out as real workflows would.
  const allTasks = projects.flatMap((project) => project.tasks)
  for (let change = 0; change < SCALE.statusChanges; change += 1) {
    const task = allTasks[change % allTasks.length]
    const current = task.path.length > 0 ? task.path[task.path.length - 1] : task.firstStatus
    const position = STATUSES.indexOf(current)
    const back = random() < 0.12 && position > 0
    const next = back
      ? STATUSES[position - 1]
      : STATUSES[Math.min(STATUSES.length - 1, position + 1 + (random() < 0.2 ? 1 : 0))]
    task.path.push(next === current ? STATUSES[Math.max(0, position - 1)] : next)
  }

  const comments: ScalePlan['comments'] = []
  for (let index = 0; index < SCALE.comments; index += 1) {
    // Half the comments land on the two big projects, the rest anywhere.
    const projectIndex =
      index % 2 === 0 ? (index % 4 === 0 ? 0 : 1) : Math.floor(random() * SCALE.projects)
    const taskIndex = Math.floor(random() * projects[projectIndex].tasks.length)
    comments.push([projectIndex, taskIndex, sentence(random, 6 + Math.floor(random() * 25))])
  }

  const libraryItems: ScalePlan['libraryItems'] = []
  for (let index = 0; index < SCALE.libraryItems; index += 1) {
    const paragraphs = Array.from({ length: 3 + Math.floor(random() * 6) }, () =>
      sentence(random, 20 + Math.floor(random() * 40))
    )
    libraryItems.push([
      index % SCALE.projects,
      `Note ${index + 1}: ${pick(random, NOUNS)}`,
      paragraphs.join('\n\n')
    ])
  }

  const viewTypes = ['board', 'list', 'calendar', 'timeline'] as const
  const savedViews: ScalePlan['savedViews'] = []
  for (let index = 0; index < SCALE.savedViews; index += 1) {
    savedViews.push([
      index % 10,
      `Saved view ${index + 1}`,
      viewTypes[index % viewTypes.length],
      pick(random, NOUNS).split(' ').pop() ?? ''
    ])
  }

  return { people, projects, comments, libraryItems, savedViews }
}
