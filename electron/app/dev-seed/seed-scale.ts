import { shiftIsoDate, todayIsoDate } from '@shared/dates'
import type { PlanningActor, PlanningWorkItem, WatchedProject } from '@shared/nexus-api'
import type { PlanningService } from '../../services/planning-service'
import type { PeopleService } from '../../services/people-service'
import type { LibraryService } from '../../services/library-service'
import type { ProjectPackageService } from '../../services/project-package-service'
import { SCALE, buildScalePlan, seededRandom } from './scale-plan'

/**
 * The scale dataset's writer (P9.1, `npm run seed:scale`). Development only:
 * `main.ts` runs it when `NEXUS_SEED_SCALE=1` and refuses that flag in a
 * packaged build. Everything goes through the services, so the search index,
 * activity and field history are the real thing; projects are created the
 * way the New project wizard creates them, folders included.
 */
export interface SeedTargets {
  planning: PlanningService
  people: PeopleService
  library: LibraryService
  packages: ProjectPackageService
  /** Where the scratch Git folders go: `C:\temp\nexus-roadmap\projects\<data name>`. */
  projectsParent: string
  log(message: string): void
}

const DAY_MS = 24 * 60 * 60 * 1000

export async function seedScaleDataset(targets: SeedTargets, now = Date.now()): Promise<void> {
  const { planning, people, library, packages, log } = targets
  const existing = (
    planning.database.prepare('SELECT COUNT(*) AS n FROM planning_work_items').get() as {
      n: number
    }
  ).n
  if (existing > 0) throw new Error('This data folder already has tasks. Seed a fresh one.')

  const plan = buildScalePlan()
  const random = seededRandom(42)
  const today = todayIsoDate()
  const started = Date.now()

  people.ensureMe('Scale tester')
  const personIds = plan.people.map((name) => people.create({ name }).id)
  const actor: PlanningActor = planning.humanActor()

  // Projects, through the wizard's own path; five get a new Git folder.
  const projects: WatchedProject[] = []
  for (const [index, planned] of plan.projects.entries()) {
    const result = await packages.createProjectWithRecords(
      {
        name: planned.name,
        color: '',
        tags: ['scale'],
        notes: '',
        folder: planned.withFolder
          ? {
              kind: 'new',
              parentPath: targets.projectsParent,
              folderName: `scale-${String(index + 1).padStart(2, '0')}`,
              initGit: true,
              addReadme: true,
              gitignore: 'general',
              initialCommit: true
            }
          : null
      },
      'points',
      () => []
    )
    projects.push(result.project)
  }
  log(`${projects.length} projects`)

  // Tasks, with milestones, then each task's status walk. One transaction
  // per project keeps the seeding to minutes rather than hours.
  const db = planning.database
  const taskIds: string[][] = []
  const statusRows: Array<{ id: string; at: number[] }> = []
  for (const [projectIndex, planned] of plan.projects.entries()) {
    const projectId = projects[projectIndex].id
    const ids: string[] = []
    db.transaction(() => {
      const milestones = Array.from({ length: SCALE.milestonesPerProject }, (_, index) =>
        planning.createMilestone(projectId, {
          name: `Milestone ${index + 1}`,
          targetDate: shiftIsoDate(today, -60 + index * 45)
        })
      )
      for (const task of planned.tasks) {
        const item: PlanningWorkItem = planning.createWorkItem(
          projectId,
          {
            title: task.title,
            description: task.description,
            priority: task.priority,
            labels: task.labels,
            acceptanceCriteria: task.checklist,
            dependencyIds: task.dependsOn.map((index) => ids[index]),
            startDate: task.startOffset === null ? null : shiftIsoDate(today, task.startOffset),
            targetDate: task.dueOffset === null ? null : shiftIsoDate(today, task.dueOffset),
            assigneeId: task.assignee === null ? null : personIds[task.assignee],
            milestoneId: task.milestone === null ? null : milestones[task.milestone].id,
            parentWorkItemId: task.parent === null ? null : ids[task.parent],
            subtaskPhaseNumber: task.parent === null ? undefined : 1,
            status: task.firstStatus
          },
          actor
        )
        ids.push(item.id)
        for (const text of task.checklist.slice(0, task.checked)) {
          planning.setChecklistItemChecked(item.id, text, true, actor)
        }
        for (const status of task.path) planning.updateWorkItem(item.id, { status }, actor)
      }
    })()
    taskIds.push(ids)
    log(`${planned.name}: ${planned.tasks.length} tasks`)
  }

  // Back-dating, and only here (P9.1): the services stamp every row with the
  // time it is written, so the seeder rewrites the timestamps of the rows it
  // just wrote, to spread each task's history over the last 180 days. Lead
  // time, cycle time, reports and activity then read like months of use.
  const historyStart = now - SCALE.historyDays * DAY_MS
  const historyRows = db.prepare(
    'SELECT sequence FROM planning_status_history WHERE work_item_id = ? ORDER BY sequence'
  )
  const setHistoryAt = db.prepare('UPDATE planning_status_history SET at = ? WHERE sequence = ?')
  const setCreatedAt = db.prepare(
    'UPDATE planning_work_items SET created_at = ?, updated_at = ? WHERE id = ?'
  )
  const setChangesAt = db.prepare(
    'UPDATE planning_field_changes SET at = ? WHERE work_item_id = ? AND at >= ?'
  )
  db.transaction(() => {
    for (const ids of taskIds) {
      for (const id of ids) {
        const rows = historyRows.all(id) as Array<{ sequence: number }>
        const created = historyStart + Math.floor(random() * (SCALE.historyDays - 10) * DAY_MS)
        let at = created
        const stamps: number[] = []
        for (const row of rows) {
          setHistoryAt.run(at, row.sequence)
          stamps.push(at)
          at = Math.min(now - 60_000, at + Math.floor(random() * 6 * DAY_MS) + 60_000)
        }
        setCreatedAt.run(created, stamps[stamps.length - 1] ?? created, id)
        setChangesAt.run(created, id, started)
        statusRows.push({ id, at: stamps })
      }
    }
  })()
  const changes = statusRows.reduce((sum, row) => sum + Math.max(0, row.at.length - 1), 0)
  log(`${changes} status changes over ${SCALE.historyDays} days`)

  db.transaction(() => {
    for (const [projectIndex, taskIndex, body] of plan.comments) {
      planning.addComment(taskIds[projectIndex][taskIndex], body, actor)
    }
  })()
  log(`${plan.comments.length} comments`)

  for (const [projectIndex, title, body] of plan.libraryItems) {
    library.createItem(projects[projectIndex].id, { kind: 'note', title, body })
  }
  log(`${plan.libraryItems.length} Library items`)

  for (const [projectIndex, name, viewType, query] of plan.savedViews) {
    planning.views.create(projects[projectIndex].id, {
      name,
      viewType,
      config: { filter: { match: 'all', conditions: [] }, query, options: {} }
    })
  }
  log(`${plan.savedViews.length} saved views`)
  log(`Seeded in ${Math.round((Date.now() - started) / 1000)} s`)
}
