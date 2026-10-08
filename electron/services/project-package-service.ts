import fs from 'node:fs'
import path from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import type {
  NewProjectFolder,
  NewProjectRequest,
  NewProjectResult,
  PlanningActor,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  ProjectPackageInclude,
  ProjectTemplateSummary,
  SaveProjectTemplateInput,
  WatchedProject,
  EstimateUnit
} from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { todayIsoDate } from '@shared/dates'
import { paletteColorFor } from '@shared/project-colors'
import {
  PROJECT_PACKAGE_FORMAT,
  packageCreationOrder,
  relativePackageDate,
  resolvePackageDate,
  summarizeProjectPackage,
  validateProjectPackage,
  type PackageDate,
  type PackageTask,
  type ProjectPackage
} from '@shared/project-package'
import { BUILT_IN_TEMPLATES } from '@shared/templates'
import type { PlanningService } from './planning-service'
import { PeopleRepository } from './database/people-repository'
import { LibraryRepository } from './database/library-repository'
import { insertLibraryTextItem } from './library-service'
import { deleteProjectRows } from './project-removal-service'

/** A saved template's id: the name of its file in `<dataDir>/templates/`. */
const SAVED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MAX_TEMPLATE_NAME = 80
const MAX_TEMPLATE_DESCRIPTION = 200

export interface CreateFromPackageOptions {
  name?: string
  color?: string
  notes?: string
  tags?: string[]
  folder?: NewProjectFolder
  /** Shown in each task's activity: "Created from template '<name>'". */
  templateName?: string
}

export interface ExportPackageOptions {
  kind: 'template' | 'export'
  /** Dates become offsets from today (`+14d`), so a template starts when it is used. */
  relativeDates: boolean
  include?: ProjectPackageInclude
}

export interface ProjectPackageServiceDependencies {
  planning: PlanningService
  /**
   * Registers the project in `config.json` (and creates its folder, when
   * asked), with the id its records were written under. The last step.
   */
  registerProject(
    request: NewProjectRequest,
    fixed: { id: string; estimateUnit: EstimateUnit }
  ): Promise<NewProjectResult<WatchedProject>>
  /** A registered project, or throws. */
  getProject(projectId: string): WatchedProject
  dataDir: string
  appVersion: string
}

/**
 * Projects from packages and packages from projects (P5.8): the one
 * serializer for the project package format, which templates, the sample
 * project and P6.1's export and import share; `validateProjectPackage` is
 * the one parser. Also keeps the templates people save, as package files in
 * `<dataDir>/templates/`.
 *
 * Creating a project writes every record in one database transaction first,
 * then the config entry; if the config entry fails, the records go again, so
 * no half project is ever left behind.
 */
export class ProjectPackageService {
  constructor(private readonly deps: ProjectPackageServiceDependencies) {}

  private get templatesDir(): string {
    return path.join(this.deps.dataDir, 'templates')
  }

  // ─── Creating a project ───────────────────────────────────────────────────

  async createProjectFromPackage(
    pkg: ProjectPackage,
    options: CreateFromPackageOptions = {},
    today = todayIsoDate()
  ): Promise<NewProjectResult<WatchedProject>> {
    const checked = validateProjectPackage(pkg)
    if (!checked.ok) throw new Error(checked.error)
    const source = checked.value
    const projectId = uuidv4()
    const actor: PlanningActor = {
      ...this.deps.planning.humanActor(),
      template: options.templateName ?? source.project.name
    }
    const createdPeople = this.deps.planning.createRecordsForNewProject(projectId, () =>
      this.writeRecords(projectId, source, actor, today)
    )
    try {
      return await this.deps.registerProject(
        {
          name: options.name?.trim() || source.project.name,
          color: options.color || source.project.color || '',
          notes: options.notes ?? '',
          tags: options.tags ?? [],
          folder: options.folder ?? null
        },
        { id: projectId, estimateUnit: source.project.estimateUnit }
      )
    } catch (error) {
      this.removeRecords(projectId, createdPeople)
      throw error
    }
  }

  async createProjectFromTemplate(
    templateId: string,
    request: Omit<CreateFromPackageOptions, 'templateName'>,
    today = todayIsoDate()
  ): Promise<NewProjectResult<WatchedProject>> {
    const pkg = this.getTemplatePackage(templateId)
    return this.createProjectFromPackage(
      pkg,
      { ...request, templateName: pkg.project.name },
      today
    )
  }

  /** Writes every record of the package; returns the ids of the people it created. */
  private writeRecords(
    projectId: string,
    pkg: ProjectPackage,
    actor: PlanningActor,
    today: string
  ): string[] {
    const planning = this.deps.planning
    const day = (value: PackageDate | null) => resolvePackageDate(value, today)

    // People are matched to existing people by exact name, else created.
    const peopleRepository = new PeopleRepository(planning.database)
    const existing = peopleRepository.list(true)
    const personIds = new Map<string, string>()
    const createdPeople: string[] = []
    for (const person of pkg.people) {
      const match = existing.find((candidate) => candidate.name === person.name)
      if (match) {
        personIds.set(person.ref, match.id)
        continue
      }
      const id = uuidv4()
      peopleRepository.insert({
        id,
        name: person.name,
        initials: person.initials,
        color: person.color ?? paletteColorFor(id),
        isMe: false,
        at: Date.now()
      })
      existing.push({ ...peopleRepository.get(id)! })
      personIds.set(person.ref, id)
      createdPeople.push(id)
    }

    const goalIds = new Map<string, string>()
    for (const goal of pkg.goals) {
      const created = planning.createGoal(projectId, { title: goal.title, outcome: goal.outcome })
      if (goal.status !== 'active') planning.updateGoal(created.id, { status: goal.status })
      goalIds.set(goal.ref, created.id)
    }

    const milestoneIds = new Map<string, string>()
    for (const milestone of pkg.milestones) {
      const created = planning.createMilestone(projectId, {
        goalId: milestone.goalRef ? goalIds.get(milestone.goalRef)! : null,
        name: milestone.name,
        outcome: milestone.outcome,
        targetDate: day(milestone.targetDate),
        successCriteria: milestone.successCriteria
      })
      if (milestone.status !== 'planned')
        planning.updateMilestone(created.id, { status: milestone.status })
      milestoneIds.set(milestone.ref, created.id)
    }

    // Every ref a task names exists before the task: parents and dependencies first.
    const taskIds = new Map<string, string>()
    for (const task of packageCreationOrder(pkg.tasks)) {
      const item = planning.createWorkItem(
        projectId,
        {
          title: task.title,
          description: task.description,
          status: task.status,
          priority: task.priority,
          labels: task.labels,
          acceptanceCriteria: task.checklist.map((entry) => entry.text),
          dependencyIds: task.dependsOnRefs.map((ref) => taskIds.get(ref)!),
          targetDate: day(task.dueDate),
          startDate: day(task.startDate),
          assigneeId: task.assigneeRef ? personIds.get(task.assigneeRef)! : null,
          estimate: task.estimate,
          milestoneId: task.milestoneRef ? milestoneIds.get(task.milestoneRef)! : null,
          parentWorkItemId: task.parentRef ? taskIds.get(task.parentRef)! : null
        },
        actor
      )
      taskIds.set(task.ref, item.id)
      for (const entry of task.checklist) {
        if (entry.checked) planning.setChecklistItemChecked(item.id, entry.text, true, actor)
      }
      if (task.recurrence) {
        planning.setRecurrence(
          item.id,
          {
            rule: task.recurrence.rule,
            endsOn: day(task.recurrence.endsOn),
            remaining: task.recurrence.remaining
          },
          actor
        )
      }
    }

    for (const label of pkg.labels) planning.setLabelColor(projectId, label.name, label.color)

    for (const decision of pkg.decisions) {
      planning.createDecision(projectId, {
        title: decision.title,
        context: decision.context,
        decision: decision.decision,
        alternativesConsidered: decision.alternatives,
        consequences: decision.consequences,
        date: day(decision.date) ?? undefined,
        linkedWorkItemIds: decision.taskRefs.map((ref) => taskIds.get(ref)!)
      })
    }

    for (const comment of pkg.comments) {
      planning.addComment(
        taskIds.get(comment.taskRef)!,
        comment.body,
        comment.authorRef
          ? { kind: 'human', personId: personIds.get(comment.authorRef)! }
          : actor
      )
    }

    const libraryRepository = new LibraryRepository(planning.database)
    for (const item of pkg.library) {
      insertLibraryTextItem(libraryRepository, projectId, {
        kind: item.kind,
        title: item.title,
        summary: item.summary,
        body: item.body,
        url: item.url ?? undefined,
        aiAccess: item.aiAccess ?? undefined,
        tags: item.tags
      })
    }
    return createdPeople
  }

  /** Undoes a creation whose config entry failed: its rows, and the people it added. */
  private removeRecords(projectId: string, createdPeople: string[]): void {
    const db = this.deps.planning.database
    try {
      deleteProjectRows(db, projectId)
      const remove = db.prepare('DELETE FROM people WHERE id = ?')
      db.transaction(() => createdPeople.forEach((id) => remove.run(id)))()
    } catch (error) {
      console.error(`Could not clean up the records of project ${projectId}:`, error)
    }
  }

  // ─── Exporting a project ──────────────────────────────────────────────────

  /**
   * The project as a package. A template drops comments, activity, agent
   * links and completed state (Done tasks go back to the backlog, ticks are
   * cleared); P6.1's full export builds on the `export` kind.
   */
  exportProjectAsPackage(
    projectId: string,
    options: ExportPackageOptions,
    today = todayIsoDate()
  ): ProjectPackage {
    const project = this.deps.getProject(projectId)
    const planning = this.deps.planning
    const db = planning.database
    const template = options.kind === 'template'
    const include: Required<ProjectPackageInclude> = {
      tasks: options.include?.tasks ?? true,
      milestones: options.include?.milestones ?? true,
      labels: options.include?.labels ?? true,
      people: options.include?.people ?? true,
      decisions: options.include?.decisions ?? true,
      library: options.include?.library ?? true,
      comments: !template && (options.include?.comments ?? true)
    }
    const day = (value: string | null): PackageDate | null =>
      options.relativeDates ? relativePackageDate(value, today) : value
    const idsInOrder = (table: string, where = ''): string[] =>
      (
        db
          .prepare(
            `SELECT id FROM ${table} WHERE project_id = ? ${where} ORDER BY created_at, rowid`
          )
          .all(projectId) as { id: string }[]
      ).map((row) => row.id)

    const goalRefs = new Map<string, string>()
    const goals = include.milestones
      ? planning
          .listGoals(projectId)
          .sort(byOrder(idsInOrder('planning_goals')))
          .map((goal, index) => {
            const ref = `g${index + 1}`
            goalRefs.set(goal.id, ref)
            return { ref, title: goal.title, outcome: goal.outcome, status: goal.status }
          })
      : []
    const milestoneRefs = new Map<string, string>()
    const milestones = include.milestones
      ? planning
          .listMilestones(projectId)
          .sort(byOrder(idsInOrder('planning_milestones')))
          .map((milestone, index) => {
            const ref = `m${index + 1}`
            milestoneRefs.set(milestone.id, ref)
            return {
              ref,
              goalRef: milestone.goalId ? (goalRefs.get(milestone.goalId) ?? null) : null,
              name: milestone.name,
              outcome: milestone.outcome,
              targetDate: day(milestone.targetDate),
              successCriteria: milestone.successCriteria,
              status: template ? 'planned' : milestone.status
            }
          })
      : []

    const items = include.tasks
      ? planning
          .listWorkItems(projectId)
          .sort(
            byOrder(
              idsInOrder('planning_work_items', 'AND archived_at IS NULL AND deleted_at IS NULL')
            )
          )
      : []
    const taskRefs = new Map(items.map((item, index) => [item.id, `t${index + 1}`]))
    const personRefs = new Map<string, string>()
    const personRef = (personId: string | null): string | null => {
      if (!personId || !include.people) return null
      if (!personRefs.has(personId)) personRefs.set(personId, `p${personRefs.size + 1}`)
      return personRefs.get(personId)!
    }
    const tasks: PackageTask[] = items.map((item) => this.exportTask(item, taskRefs, {
      template,
      milestoneRef: item.milestoneId ? (milestoneRefs.get(item.milestoneId) ?? null) : null,
      assigneeRef: personRef(item.assigneeId),
      day
    }))

    const comments = include.comments
      ? items.flatMap((item) =>
          planning
            .listComments(item.id)
            .filter((comment) => comment.deletedAt === null)
            .map((comment) => ({
              taskRef: taskRefs.get(item.id)!,
              authorRef: personRef(comment.authorPersonId),
              body: comment.body
            }))
        )
      : []

    const peopleRepository = new PeopleRepository(db)
    const people = [...personRefs.entries()].flatMap(([id, ref]) => {
      const person = peopleRepository.get(id)
      return person
        ? [
            {
              ref,
              name: person.name,
              initials: peopleRepository.storedInitials(id),
              color: person.color
            }
          ]
        : []
    })

    const usedLabels = new Set(tasks.flatMap((task) => task.labels))
    const labels = include.labels
      ? planning
          .listProjectLabels(projectId)
          .filter((label) => usedLabels.has(label.name))
          .map((label) => ({ name: label.name, color: label.color }))
      : []

    const decisions = include.decisions
      ? planning
          .listDecisions(projectId)
          .sort(byOrder(idsInOrder('planning_decisions')))
          .map((decision) => ({
            title: decision.title,
            context: decision.context,
            decision: decision.decision,
            alternatives: decision.alternativesConsidered,
            consequences: decision.consequences,
            date: day(decision.date),
            taskRefs: decision.linkedWorkItemIds.flatMap((id) =>
              taskRefs.has(id) ? [taskRefs.get(id)!] : []
            )
          }))
      : []

    const library = include.library
      ? new LibraryRepository(db)
          .listItems(projectId, { includeArchived: false }, null)
          .filter(
            (item): item is typeof item & { kind: 'brief' | 'guide' | 'note' | 'link' } =>
              item.kind === 'brief' ||
              item.kind === 'guide' ||
              item.kind === 'note' ||
              item.kind === 'link'
          )
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title))
          .map((item) => ({
            kind: item.kind,
            title: item.title,
            summary: item.summary,
            body: item.body,
            url: item.url,
            aiAccess: item.aiAccess,
            tags: item.tags
          }))
      : []

    const pkg: ProjectPackage = {
      format: PROJECT_PACKAGE_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      app: { name: BRAND.name, version: this.deps.appVersion },
      template: template ? { description: 'Saved from a project.', icon: 'file' } : null,
      project: {
        name: project.name,
        color: project.color || null,
        estimateUnit: project.estimateUnit ?? 'points'
      },
      people,
      labels,
      goals,
      milestones,
      tasks,
      decisions,
      comments,
      library
    }
    return pkg
  }

  private exportTask(
    item: PlanningWorkItem,
    taskRefs: Map<string, string>,
    context: {
      template: boolean
      milestoneRef: string | null
      assigneeRef: string | null
      day: (value: string | null) => PackageDate | null
    }
  ): PackageTask {
    const recurrence = this.deps.planning.getRecurrence(item.id)
    const status: PlanningWorkItemStatus =
      context.template && item.status !== 'ready' ? 'backlog' : item.status
    return {
      ref: taskRefs.get(item.id)!,
      milestoneRef: context.milestoneRef,
      parentRef: item.parentWorkItemId ? (taskRefs.get(item.parentWorkItemId) ?? null) : null,
      title: item.title,
      description: item.description,
      status,
      priority: item.priority,
      labels: item.labels,
      checklist: item.acceptanceCriteria.map((text) => ({
        text,
        checked: !context.template && item.checkedCriteria.includes(text)
      })),
      assigneeRef: context.assigneeRef,
      startDate: context.day(item.startDate),
      dueDate: context.day(item.targetDate),
      estimate: item.estimate,
      dependsOnRefs: item.dependencyIds.flatMap((id) =>
        taskRefs.has(id) ? [taskRefs.get(id)!] : []
      ),
      recurrence: recurrence
        ? {
            rule: recurrence.rule,
            endsOn: context.day(recurrence.endsOn),
            remaining: recurrence.remaining
          }
        : null
    }
  }

  // ─── Templates ────────────────────────────────────────────────────────────

  /** Built-in templates, in their order, then saved ones, newest first. */
  listTemplates(): ProjectTemplateSummary[] {
    const builtIn = BUILT_IN_TEMPLATES.flatMap(({ id, json }) => {
      const checked = validateProjectPackage(json)
      if (!checked.ok) {
        console.error(`Built-in template ${id} is not a valid package: ${checked.error}`)
        return []
      }
      return [summaryOf(id, 'built-in', checked.value)]
    })
    return [...builtIn, ...this.savedTemplates().map(({ id, pkg }) => summaryOf(id, 'saved', pkg))]
  }

  getTemplatePackage(templateId: string): ProjectPackage {
    const builtIn = BUILT_IN_TEMPLATES.find((entry) => entry.id === templateId)
    const json = builtIn ? builtIn.json : this.readSaved(templateId)
    const checked = validateProjectPackage(json)
    if (!checked.ok) throw new Error(`This template can't be used: ${checked.error}`)
    return checked.value
  }

  /** "Save as template…": the project as a template in `<dataDir>/templates/`. */
  saveProjectAsTemplate(
    projectId: string,
    input: SaveProjectTemplateInput,
    today = todayIsoDate()
  ): ProjectTemplateSummary {
    const name = templateName(input?.name)
    const description = templateDescription(input?.description)
    const pkg = this.exportProjectAsPackage(
      projectId,
      { kind: 'template', relativeDates: input?.relativeDates !== false, include: input?.include },
      today
    )
    pkg.project.name = name
    pkg.template = { description, icon: 'file' }
    const id = uuidv4()
    this.writeSaved(id, pkg)
    return summaryOf(id, 'saved', pkg)
  }

  renameTemplate(templateId: string, name: string): ProjectTemplateSummary {
    const pkg = this.savedPackage(templateId)
    pkg.project.name = templateName(name)
    this.writeSaved(templateId, pkg)
    return summaryOf(templateId, 'saved', pkg)
  }

  /** Deletes a saved template; what it returns puts it back (`restoreTemplate`). */
  deleteTemplate(templateId: string): ProjectPackage {
    const pkg = this.savedPackage(templateId)
    fs.rmSync(this.savedPath(templateId), { force: true })
    return pkg
  }

  restoreTemplate(templateId: string, json: unknown): ProjectTemplateSummary {
    if (typeof templateId !== 'string' || !SAVED_ID.test(templateId))
      throw new Error('Template not found')
    const checked = validateProjectPackage(json)
    if (!checked.ok) throw new Error(checked.error)
    if (fs.existsSync(this.savedPath(templateId))) throw new Error('That template already exists')
    this.writeSaved(templateId, checked.value)
    return summaryOf(templateId, 'saved', checked.value)
  }

  /** The template's package file, as text, for "Export file…". */
  templateFileText(templateId: string): { name: string; text: string } {
    const pkg = this.getTemplatePackage(templateId)
    return { name: pkg.project.name, text: `${JSON.stringify(pkg, null, 2)}\n` }
  }

  private savedPath(templateId: string): string {
    return path.join(this.templatesDir, `${templateId}.json`)
  }

  private readSaved(templateId: string): unknown {
    if (typeof templateId !== 'string' || !SAVED_ID.test(templateId))
      throw new Error('Template not found')
    try {
      return JSON.parse(fs.readFileSync(this.savedPath(templateId), 'utf8')) as unknown
    } catch {
      throw new Error('Template not found')
    }
  }

  private savedPackage(templateId: string): ProjectPackage {
    const checked = validateProjectPackage(this.readSaved(templateId))
    if (!checked.ok) throw new Error(`This template can't be used: ${checked.error}`)
    return checked.value
  }

  private writeSaved(templateId: string, pkg: ProjectPackage): void {
    fs.mkdirSync(this.templatesDir, { recursive: true })
    const target = this.savedPath(templateId)
    const temporary = `${target}.tmp`
    fs.writeFileSync(temporary, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
    fs.renameSync(temporary, target)
  }

  private savedTemplates(): { id: string; pkg: ProjectPackage; savedAt: number }[] {
    let names: string[] = []
    try {
      names = fs.readdirSync(this.templatesDir)
    } catch {
      return []
    }
    return names
      .flatMap((file) => {
        const id = file.replace(/\.json$/, '')
        if (!file.endsWith('.json') || !SAVED_ID.test(id)) return []
        try {
          const checked = validateProjectPackage(this.readSaved(id))
          if (!checked.ok) return []
          return [{ id, pkg: checked.value, savedAt: fs.statSync(this.savedPath(id)).mtimeMs }]
        } catch {
          return []
        }
      })
      .sort((a, b) => b.savedAt - a.savedAt)
  }
}

function byOrder(ids: string[]): (a: { id: string }, b: { id: string }) => number {
  const rank = new Map(ids.map((id, index) => [id, index]))
  return (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
}

function summaryOf(
  id: string,
  source: ProjectTemplateSummary['source'],
  pkg: ProjectPackage
): ProjectTemplateSummary {
  return {
    id,
    source,
    name: pkg.project.name,
    description: pkg.template?.description ?? '',
    icon: pkg.template?.icon ?? 'file',
    ...summarizeProjectPackage(pkg)
  }
}

function templateName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Give the template a name')
  if (value.trim().length > MAX_TEMPLATE_NAME)
    throw new Error(`A template name can be at most ${MAX_TEMPLATE_NAME} characters`)
  return value.trim()
}

function templateDescription(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Saved from a project.'
  if (typeof value !== 'string') throw new Error('The description must be text')
  if (value.trim().length > MAX_TEMPLATE_DESCRIPTION)
    throw new Error(`A description can be at most ${MAX_TEMPLATE_DESCRIPTION} characters`)
  return value.trim() || 'Saved from a project.'
}
