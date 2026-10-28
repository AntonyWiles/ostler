import fs from 'node:fs'
import type { ProjectIcon } from '@shared/project-icons'
import type { ProjectStage } from '@shared/project-stages'
import path from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import type {
  ImportSource,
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
  EstimateUnit,
  DemoKind,
  PlanningFieldDefinition,
  PlanningFieldValue,
  PlanningFieldValues,
  PlanningFieldValuesInput,
  PlanningFieldFills,
  TaskTemplateBody,
  PinKind
} from '@shared/ostler-api'
import { BRAND } from '@shared/brand'
import { LEGACY_NAMES } from '@shared/legacy-names'
import { DEMO_KIND_BY_TEMPLATE, MAX_GITHUB_LINKS_PER_TASK } from '@shared/ostler-api'
import { parseGithubReference } from '@shared/github/github-reference'
import { todayIsoDate } from '@shared/dates'
import {
  PACKAGE_TEXT_KINDS,
  PROJECT_PACKAGE_FORMAT,
  isRelativeDate,
  packageCreationOrder,
  relativePackageDate,
  resolvePackageDate,
  summarizeProjectPackage,
  templateWhiteboard,
  validateProjectPackage,
  type PackageDate,
  type PackageMilestone,
  type PackageLibraryItem,
  type PackageLinkIds,
  type PackageWhiteboard,
  type PackagePin,
  type PackageStatusUpdate,
  type PackageBudget,
  type PackageBilling,
  type PackageContact,
  type PackageTaskContact,
  type PackageBillingSettings,
  type PackageCost,
  type PackageShoppingItem,
  type PackageBaseline,
  type PackageField,
  type PackageFieldValue,
  type PackageIteration,
  type PackageSubproject,
  type PackageTaskType,
  type PackageRule,
  type PackageTask,
  type PackageTaskTemplate,
  type PackageTimeEntry,
  type PackageGithubLink,
  type PackageTaskLink,
  type ProjectPackage,
  packageDependencyLink,
  packageDependsOnLinks,
  viewFromPackage,
  viewToPackage,
  type PackageView,
  type ViewRefKind
} from '@shared/project-package'
import { BUILT_IN_TEMPLATES } from '@shared/templates'
import { rewriteItemLinkUrl, type ItemLinkIdMaps } from '@shared/item-links'
import {
  WHITEBOARD_LIMITS,
  cleanWhiteboardObject,
  type WhiteboardObjectInput
} from '@shared/whiteboard/model'
import { remapWhiteboardIds } from '@shared/whiteboard/file-format'
import { shiftDemoDates } from '@shared/demo-dates'
import { taskTypeByName } from '@shared/task-types'
import { freeProjectName } from '@shared/project-names'
import type { PlanningService } from './planning-service'
import { PeopleRepository } from './database/people-repository'
import { LibraryRepository } from './database/library-repository'
import { WhiteboardRepository } from './database/whiteboard-repository'
import { WhiteboardService } from './whiteboard-service'
import { ImportBatchRepository } from './database/import-batch-repository'
import { PersonMatcher } from './person-matcher'
import { insertLibraryTextItem } from './library-service'
import { deleteProjectRows } from './project-removal-service'
import { writeProjectArchive } from './project-archive'
import { encryptProjectFile, MIN_FILE_PASSWORD_LENGTH } from './protected-project-file'
import { t } from '@shared/i18n'
import { customColumns } from '@shared/board-columns'
import { customColumnOf } from '@shared/task-labels'
import { swapRuleRefs, swapTriggerColumn } from '@shared/planning/rule-refs'

/** A saved template's id: the name of its file in `<dataDir>/templates/`. */
const SAVED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MAX_TEMPLATE_NAME = 80
const MAX_TEMPLATE_DESCRIPTION = 200

export interface CreateFromPackageOptions {
  name?: string
  color?: string
  /** The project's icon (N5.1); else the package's, if it has one. */
  icon?: ProjectIcon | null
  notes?: string
  tags?: string[]
  folder?: NewProjectFolder
  /** Shown in each task's activity: "Created from template '<name>'". */
  templateName?: string
  /**
   * Recorded as an import (P6.1): an `import_batches` row in the same
   * transaction, and each task's origin `imported` with the batch's id.
   */
  importBatch?: { id: string; source: ImportSource; fileName: string }
  /**
   * Keep the package's history (time, billings, rules, links, status
   * updates, contacts, baselines), as a project file does, though it comes
   * from a template: the demo projects. Left out, only project files keep it.
   */
  keepHistory?: boolean
  /** Made from a demo's built-in package: marks the project as that demo. */
  demo?: DemoKind
  /** The stage to start in (`NewProjectRequest.stage`); left out, Active. */
  stage?: ProjectStage
}

/**
 * An image object of an imported whiteboard waiting for its picture (D21): the file at
 * `libraryIndex` of the package, which the importer adds after the project is made.
 */
export interface PendingWhiteboardPicture {
  whiteboardId: string
  /** The object's new id. */
  objectId: string
  libraryIndex: number
}

/** A project made from a package; `pendingPictures` only when a whiteboard waits for one. */
export type CreatedFromPackage = NewProjectResult<WatchedProject> & {
  pendingPictures?: PendingWhiteboardPicture[]
}

/** A Library file a full export copies beside its package. */
export interface ExportedLibraryFile {
  /** `library/<name>`, as the package's item says. */
  file: string
  /** The stored original in the data folder. */
  sourcePath: string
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
    fixed: { id: string; estimateUnit: EstimateUnit; taskPrefix?: string; demo?: DemoKind }
  ): Promise<NewProjectResult<WatchedProject>>
  /** A registered project, or throws. */
  getProject(projectId: string): WatchedProject
  /** Every registered project's name: a package's own name is proposed free of them. */
  projectNames?(): string[]
  dataDir: string
  appVersion: string
  /** The stored original of a Library item with a file (a full export copies it). */
  libraryFilePath?(projectId: string, itemId: string): string
  /** "Use AI agents" is on: a new project with a folder keeps Ready and In review (D34). */
  agentsOn?(): boolean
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
  ): Promise<CreatedFromPackage> {
    const checked = validateProjectPackage(pkg)
    if (!checked.ok) throw new Error(checked.error)
    const source = checked.value
    const pendingPictures: PendingWhiteboardPicture[] = []
    const actor: PlanningActor = options.importBatch
      ? this.deps.planning.humanActor()
      : {
          ...this.deps.planning.humanActor(),
          template: options.templateName ?? source.project.name
        }
    const created = await this.createProjectWithRecords(
      {
        name:
          options.name?.trim() ||
          freeProjectName(source.project.name, this.deps.projectNames?.() ?? []),
        color: options.color || source.project.color || '',
        icon: options.icon || source.project.icon || null,
        notes: options.notes ?? '',
        tags: options.tags ?? [],
        folder: options.folder ?? null,
        ...(options.stage !== undefined ? { stage: options.stage } : {})
      },
      source.project.estimateUnit,
      // A project file, a template or the sample project sets off no rules (D45).
      (projectId) =>
        this.deps.planning.withoutRules(() =>
          this.writeRecords(
            projectId,
            source,
            actor,
            today,
            options.importBatch,
            options.keepHistory ?? !options.templateName,
            (this.deps.agentsOn?.() ?? false) && (options.folder ?? null) !== null,
            options.demo !== undefined,
            pendingPictures
          )
        ),
      {
        // A project file keeps its task prefix (N9.8a); a template starts afresh.
        taskPrefix: options.templateName ? undefined : source.project.taskPrefix,
        demo: options.demo
      }
    )
    return pendingPictures.length > 0 ? { ...created, pendingPictures } : created
  }

  /**
   * A new project whose records `write` puts in, in one transaction, before
   * its config entry; if the entry fails, the records and the people `write`
   * created go again. Packages and imports into a new project (P6.1) share
   * it. `write` returns the ids of the people it created.
   */
  async createProjectWithRecords(
    request: NewProjectRequest,
    estimateUnit: EstimateUnit,
    write: (projectId: string) => string[],
    fixed: {
      /** A project file's task prefix (N9.8a), kept when no other project uses it. */
      taskPrefix?: string
      demo?: DemoKind
    } = {}
  ): Promise<NewProjectResult<WatchedProject>> {
    const projectId = uuidv4()
    const createdPeople = this.deps.planning.createRecordsForNewProject(projectId, () =>
      write(projectId)
    )
    try {
      return await this.deps.registerProject(request, {
        id: projectId,
        estimateUnit,
        ...(fixed.taskPrefix ? { taskPrefix: fixed.taskPrefix } : {}),
        ...(fixed.demo ? { demo: fixed.demo } : {})
      })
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
    // A demo project comes with its history, dated as if its anchor were today.
    const demo = BUILT_IN_TEMPLATES.find((entry) => entry.id === templateId)?.demo
    return this.createProjectFromPackage(
      demo ? shiftDemoDates(pkg, demo.anchor, today) : pkg,
      {
        ...request,
        templateName: pkg.project.name,
        ...(demo ? { keepHistory: true } : {}),
        ...(DEMO_KIND_BY_TEMPLATE[templateId] ? { demo: DEMO_KIND_BY_TEMPLATE[templateId] } : {})
      },
      today
    )
  }

  /** Writes every record of the package; returns the ids of the people it created. */
  private writeRecords(
    projectId: string,
    pkg: ProjectPackage,
    actor: PlanningActor,
    today: string,
    importBatch?: CreateFromPackageOptions['importBatch'],
    /** Time entries come with an exported project, never with a template (R2.3). */
    withTimeEntries = true,
    /** Agents are on and the new project has a folder: Ready and In review stay (D34). */
    agentsLocked = false,
    /** A demo: its people are the project's own, and leave with it. */
    ownPeople = false,
    /** Filled with the whiteboards' image objects whose pictures the importer adds later. */
    pendingPictures: PendingWhiteboardPicture[] = []
  ): string[] {
    const planning = this.deps.planning
    const day = (value: PackageDate | null) => resolvePackageDate(value, today)
    const batches = new ImportBatchRepository(planning.database)
    if (importBatch) {
      batches.insert({
        id: importBatch.id,
        projectId,
        source: importBatch.source,
        fileName: importBatch.fileName,
        createdAt: Date.now(),
        itemCount: 0,
        undoneAt: null
      })
    }

    // People are matched to existing people by exact name, else created. A demo's are its own.
    const people = new PersonMatcher(planning.database, false, projectId, ownPeople)
    const personIds = new Map<string, string>()
    for (const person of pkg.people) {
      personIds.set(person.ref, people.resolve(person.name, person.initials, person.color))
    }

    const goalIds = new Map<string, string>()
    for (const goal of pkg.goals) {
      // A measure's dates count from the day the file is used, as other dates do (N5.6a).
      const measure = goal.measure
        ? {
            ...goal.measure,
            startDate: day(goal.measure.startDate)!,
            targetDate: day(goal.measure.targetDate)!
          }
        : null
      const created = planning.createGoal(projectId, {
        title: goal.title,
        outcome: goal.outcome,
        measure
      })
      if (goal.status !== 'active') planning.updateGoal(created.id, { status: goal.status })
      goalIds.set(goal.ref, created.id)
      // Check-ins come with an exported project, never with a template.
      if (withTimeEntries && goal.checkIns && goal.checkIns.length > 0) {
        planning.goalCheckIns.importCheckIns(
          created.id,
          goal.checkIns.map((checkIn) => ({
            date: checkIn.date,
            value: checkIn.value,
            note: checkIn.note,
            recordedAt: Date.parse(checkIn.recordedAt)
          }))
        )
      }
    }

    // Workstreams, in the file's order, before the milestones and tasks in them.
    const subprojectIds = new Map<string, string>()
    for (const subproject of pkg.subprojects ?? []) {
      const created = planning.subprojects.create(projectId, {
        name: subproject.name,
        description: subproject.description,
        color: subproject.color,
        icon: subproject.icon ?? null,
        leadId: subproject.leadRef ? (personIds.get(subproject.leadRef) ?? null) : null,
        memberIds: subproject.memberRefs.flatMap((ref) => personIds.get(ref) ?? []),
        status: subproject.status
      })
      subprojectIds.set(subproject.ref, created.id)
    }
    const subprojectOf = (ref: string | undefined): string | null =>
      ref ? (subprojectIds.get(ref) ?? null) : null

    const milestoneIds = new Map<string, string>()
    for (const milestone of pkg.milestones) {
      const created = planning.createMilestone(projectId, {
        goalId: milestone.goalRef ? goalIds.get(milestone.goalRef)! : null,
        subprojectId: subprojectOf(milestone.subprojectRef),
        name: milestone.name,
        outcome: milestone.outcome,
        targetDate: day(milestone.targetDate),
        successCriteria: milestone.successCriteria
      })
      if (milestone.status !== 'planned')
        planning.updateMilestone(created.id, { status: milestone.status })
      milestoneIds.set(milestone.ref, created.id)
    }
    // Rounds (N5.7a): each schedule, with its next start counted from today in
    // a template, and the round each was made from.
    for (const milestone of pkg.milestones) {
      if (!milestone.repeat && !milestone.roundStart && !milestone.previousRoundRef) continue
      const nextStart = milestone.repeat ? day(milestone.repeat.nextStart) : null
      const previousRoundId = milestone.previousRoundRef
        ? (milestoneIds.get(milestone.previousRoundRef) ?? null)
        : null
      const id = milestoneIds.get(milestone.ref)!
      planning.rounds.importRound(id, {
        repeat: milestone.repeat && nextStart ? { ...milestone.repeat, nextStart } : null,
        previousRoundId: previousRoundId === id ? null : previousRoundId,
        roundStart: milestone.roundStart ? day(milestone.roundStart) : null
      })
    }

    // Iterations (R6.1). One that overlaps an iteration the project has already
    // is left out, and its tasks join none.
    const iterationIds = new Map<string, string>()
    for (const iteration of pkg.iterations ?? []) {
      const startDate = day(iteration.startDate)
      const endDate = day(iteration.endDate)
      if (!startDate || !endDate) continue
      try {
        const created = planning.iterations.importIteration(projectId, {
          name: iteration.name,
          startDate,
          endDate,
          goal: iteration.goal,
          status: iteration.status,
          summary: iteration.summary ? { ...iteration.summary, carriedToIterationId: null } : null
        })
        iterationIds.set(iteration.ref, created.id)
      } catch {
        // Overlap or a second active one: the project's own iterations win.
      }
    }

    // Task types (N2.7a): one named like a type the project has already is
    // reused; past the project's limit, its tasks come in with none.
    const typeIds = new Map<string, string>()
    /** Types this file made, by ref: only these take the file's fields and template (N2.7b). */
    const madeTypes = new Map<string, string>()
    for (const type of pkg.taskTypes ?? []) {
      const existing = taskTypeByName(planning.taskTypes.list(projectId), type.name)
      try {
        const id =
          existing?.id ??
          planning.taskTypes.create(projectId, {
            name: type.name,
            icon: type.icon,
            color: type.color
          }).id
        typeIds.set(type.ref, id)
        if (!existing) madeTypes.set(type.ref, id)
      } catch {
        // Over the limit: the project's own types win.
      }
    }

    // Custom fields (R2.2): a field named like one the project has already is reused.
    const fieldIds = new Map<string, PlanningFieldDefinition>()
    const optionIds = new Map<string, string>()
    const existingFields = planning.listFields(projectId)
    for (const field of pkg.fields ?? []) {
      const created =
        existingFields.find(
          (candidate) =>
            candidate.name.toLowerCase() === field.name.toLowerCase() &&
            candidate.type === field.type
        ) ??
        planning.createField(projectId, {
          name: field.name,
          type: field.type,
          options: field.options.map((option) => ({
            name: option.name,
            ...(option.color ? { color: option.color } : {})
          })),
          ...(field.aiInstruction ? { aiInstruction: field.aiInstruction } : {})
        })
      fieldIds.set(field.ref, created)
      for (const option of field.options) {
        const match = created.options.find(
          (candidate) => candidate.name.toLowerCase() === option.name.toLowerCase()
        )
        if (match) optionIds.set(`${field.ref}/${option.ref}`, match.id)
      }
    }
    const fieldValuesOf = (task: ProjectPackage['tasks'][number]): PlanningFieldValuesInput => {
      const values: PlanningFieldValuesInput = {}
      for (const [fieldRef, value] of Object.entries(task.fieldValues ?? {})) {
        const field = fieldIds.get(fieldRef)
        if (!field) continue
        const option = (ref: string) => optionIds.get(`${fieldRef}/${ref}`)
        if (field.type === 'choice') {
          const id = option(String(value))
          if (id) values[field.id] = id
        } else if (field.type === 'choices') {
          const ids = (value as string[]).flatMap((ref) => option(ref) ?? [])
          if (ids.length > 0) values[field.id] = ids
        } else if (field.type === 'date') {
          const resolved = day(String(value))
          if (resolved) values[field.id] = resolved
        } else values[field.id] = value as PlanningFieldValue
      }
      return values
    }

    // The project's own columns (MOP-26), before the tasks in them.
    const fileColumns = pkg.columns?.custom ?? []
    const columnIds = new Map<string, { id: string; countsAs: string }>()
    planning.columns.bringIn(projectId, fileColumns).forEach((id, index) => {
      if (id) columnIds.set(fileColumns[index].ref, { id, countsAs: fileColumns[index].countsAs })
    })
    const columnOf = (task: ProjectPackage['tasks'][number]): string | null => {
      const column = task.columnRef ? columnIds.get(task.columnRef) : undefined
      return column && column.countsAs === task.status ? column.id : null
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
          columnId: columnOf(task),
          priority: task.priority,
          labels: task.labels,
          acceptanceCriteria: task.checklist.map((entry) => entry.text),
          dependencyLinks: task.dependsOnRefs.map((ref) => ({
            id: taskIds.get(ref)!,
            ...packageDependencyLink(task, ref)
          })),
          targetDate: day(task.dueDate),
          startDate: day(task.startDate),
          showFrom: task.showFrom === undefined ? null : day(task.showFrom),
          someday: task.someday === true,
          impact: task.impact ?? null,
          effort: task.effort ?? null,
          assigneeId: task.assigneeRef ? personIds.get(task.assigneeRef)! : null,
          estimate: task.estimate,
          milestoneId: task.milestoneRef ? milestoneIds.get(task.milestoneRef)! : null,
          parentWorkItemId: task.parentRef ? taskIds.get(task.parentRef)! : null,
          iterationId: task.iterationRef ? (iterationIds.get(task.iterationRef) ?? null) : null,
          typeId: task.typeRef ? (typeIds.get(task.typeRef) ?? null) : null,
          subprojectId: subprojectOf(task.subprojectRef),
          fieldValues: fieldValuesOf(task)
        },
        actor,
        importBatch ? 'imported' : 'human',
        importBatch?.id ?? null,
        // A project file's tasks keep their numbers (N9.8a); a template's start afresh.
        { number: withTimeEntries ? task.number : null }
      )
      taskIds.set(task.ref, item.id)
      // Values Ostler AI filled (N8.4) stay marked as its, with the text they came from.
      const aiFills: PlanningFieldFills = {}
      for (const [fieldRef, fill] of Object.entries(task.aiFills ?? {})) {
        const field = fieldIds.get(fieldRef)
        if (field) aiFills[field.id] = { filledBy: 'ostler-ai', sourceHash: fill.sourceHash }
      }
      if (Object.keys(aiFills).length > 0) planning.markFieldFills(item.id, aiFills)
      for (const entry of task.checklist) {
        if (entry.checked) planning.setChecklistItemChecked(item.id, entry.text, true, actor)
        // An item's date and person (N2.2); a person left out of the file is dropped.
        const dueDate = entry.dueDate === undefined ? null : day(entry.dueDate)
        const assigneeId = entry.assigneeRef ? (personIds.get(entry.assigneeRef) ?? null) : null
        if (dueDate !== null || assigneeId !== null)
          planning.setChecklistItemDetails(item.id, entry.text, { dueDate, assigneeId }, actor)
      }
      // Closed before its repeat is set, so it makes no next occurrence here.
      if (task.resolution === 'wont-do')
        planning.closeWorkItemsAsWontDo([item.id], task.resolutionReason ?? '', actor)
      if (task.recurrence) {
        // Take turns (N2.3): people by ref, as the assignee travels.
        const rotation = (task.recurrence.rotationRefs ?? []).map((ref) => personIds.get(ref)!)
        planning.setRecurrence(
          item.id,
          {
            rule: task.recurrence.rule,
            endsOn: day(task.recurrence.endsOn),
            remaining: task.recurrence.remaining,
            ...(rotation.length > 0 ? { rotation, nextIndex: task.recurrence.nextIndex ?? 0 } : {}),
            ...(task.recurrence.goToAgents ? { goToAgents: true } : {})
          },
          actor
        )
      }
    }

    // The task of the earlier round each copy came from (N5.7a).
    for (const task of pkg.tasks)
      if (task.roundSourceRef && task.roundSourceRef !== task.ref)
        planning.rounds.importRoundSource(taskIds.get(task.ref)!, taskIds.get(task.roundSourceRef)!)

    // Made parents and dependencies first; shown in the order the file lists them.
    planning.keepListedOrder(
      projectId,
      pkg.tasks.map((task) => taskIds.get(task.ref)!)
    )

    for (const label of pkg.labels) planning.setLabelColor(projectId, label.name, label.color)

    const decisionIds: string[] = []
    for (const decision of pkg.decisions) {
      const created = planning.createDecision(projectId, {
        title: decision.title,
        context: decision.context,
        decision: decision.decision,
        alternativesConsidered: decision.alternatives,
        consequences: decision.consequences,
        date: day(decision.date) ?? undefined,
        linkedWorkItemIds: decision.taskRefs.map((ref) => taskIds.get(ref)!)
      })
      decisionIds.push(created.id)
    }

    for (const comment of pkg.comments) {
      planning.addComment(
        taskIds.get(comment.taskRef)!,
        comment.body,
        comment.authorRef ? { kind: 'human', personId: personIds.get(comment.authorRef)! } : actor
      )
    }

    // Billings (N6.4) come with an exported project, never with a template,
    // before the time entries that name them.
    const billingIds = new Map<string, string>()
    if (withTimeEntries && pkg.billings && pkg.billings.length > 0) {
      const ids = planning.billing.importBillings(
        projectId,
        pkg.billings.map((billing) => ({
          from: billing.from,
          to: billing.to,
          markedAt: Date.parse(billing.markedAt),
          entryCount: billing.entryCount,
          billableSeconds: billing.billableSeconds,
          hourlyRate: billing.hourlyRate,
          amount: billing.amount,
          currency: billing.currency
        }))
      )
      pkg.billings.forEach((billing, index) => billingIds.set(billing.ref, ids[index]))
    }

    // Time entries (R2.3) come with an exported project, never with a template.
    if (withTimeEntries && pkg.timeEntries && pkg.timeEntries.length > 0) {
      const now = Date.now()
      planning.time.importEntries(
        projectId,
        pkg.timeEntries.map((entry) => ({
          id: uuidv4(),
          projectId,
          workItemId: taskIds.get(entry.taskRef)!,
          workItemTitle: '',
          personId: entry.personRef ? (personIds.get(entry.personRef) ?? null) : null,
          startedAt: Date.parse(entry.startedAt),
          durationSeconds: entry.durationSeconds,
          note: entry.note,
          source: entry.source,
          billable: entry.billable === true,
          billingId: entry.billingRef ? (billingIds.get(entry.billingRef) ?? null) : null,
          createdAt: now,
          updatedAt: now
        }))
      )
    }

    // GitHub links (R4.4) come with an exported project, never with a template,
    // and without a cache: titles and states are fetched when someone opens the task.
    if (withTimeEntries && pkg.githubLinks && pkg.githubLinks.length > 0) {
      const seen = new Set<string>()
      for (const link of pkg.githubLinks) {
        const reference = parseGithubReference(link.url, null)
        const workItemId = taskIds.get(link.taskRef)!
        const key =
          `${workItemId} ${reference.owner}/${reference.repo}#${reference.number}`.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        if (planning.githubLinks.listForWorkItem(workItemId).length >= MAX_GITHUB_LINKS_PER_TASK)
          continue
        planning.githubLinks.add(projectId, workItemId, reference)
      }
    }

    // Links between tasks (N2.4) come with an exported project, never with a
    // template; the parser has already dropped any to a task not in the file.
    if (withTimeEntries && pkg.taskLinks)
      for (const link of pkg.taskLinks)
        planning.addWorkItemLink(
          taskIds.get(link.fromRef)!,
          taskIds.get(link.toRef)!,
          link.kind,
          actor
        )

    // The Board's columns (R2.4), after the tasks: a column a task landed in stays shown.
    if (pkg.columns)
      planning.columns.adopt(
        projectId,
        { names: pkg.columns.names, hidden: pkg.columns.hidden },
        { agentsLocked }
      )

    // Rules (R6.2) come with an exported project, never with a template. One
    // naming a person, milestone or field the file doesn't carry is left out.
    if (withTimeEntries && pkg.rules && pkg.rules.length > 0) {
      for (const rule of pkg.rules) {
        const column = (ref: string) => columnIds.get(ref)?.id
        const swapped = swapRuleRefs(rule, {
          person: (ref) => personIds.get(ref),
          milestone: (ref) => milestoneIds.get(ref),
          column,
          field: (ref, value) => {
            const field = fieldIds.get(ref)
            if (!field) return undefined
            const option = (optionRef: string) => optionIds.get(`${ref}/${optionRef}`)
            if (field.type === 'choice') {
              const id = option(String(value))
              return id ? { fieldId: field.id, value: id } : undefined
            }
            if (field.type === 'choices' && Array.isArray(value)) {
              const ids = value.map((entry) => option(String(entry)))
              return ids.every((id) => id !== undefined)
                ? { fieldId: field.id, value: ids as string[] }
                : undefined
            }
            return { fieldId: field.id, value }
          }
        })
        if (!swapped) continue
        try {
          planning.rules.create(projectId, {
            ...rule,
            trigger: swapTriggerColumn(rule.trigger, column),
            ...swapped
          })
        } catch {
          // A rule the project can't take (its limit, say) is left out like a missing ref.
        }
      }
    }

    const templateIds = new Map<string, string>()
    // The project's own task templates (N2.1), through the one task template
    // store. Their field values stay relative; one the project can't take is
    // left out like a rule that names a missing ref.
    for (const saved of pkg.taskTemplates ?? []) {
      const fieldValues: PlanningFieldValues = {}
      for (const [fieldRef, value] of Object.entries(saved.fieldValues ?? {})) {
        const field = fieldIds.get(fieldRef)
        if (!field) continue
        const option = (ref: string) => optionIds.get(`${fieldRef}/${ref}`)
        if (field.type === 'choice') {
          const id = option(String(value))
          if (id) fieldValues[field.id] = id
        } else if (field.type === 'choices') {
          const ids = (value as string[]).flatMap((ref) => option(ref) ?? [])
          if (ids.length > 0) fieldValues[field.id] = ids
        } else fieldValues[field.id] = value as PlanningFieldValue
      }
      try {
        const made = planning.taskTemplates.save({
          name: saved.name,
          projectId,
          body: {
            ...saved.body,
            assigneeId: saved.assigneeRef ? (personIds.get(saved.assigneeRef) ?? null) : null,
            ...withChecklistPeople(saved.body, saved.checklistAssigneeRefs, personIds),
            fieldValues
          },
          playbook: saved.playbook === true
        })
        templateIds.set(saved.name.toLocaleLowerCase(), made.id)
      } catch {
        // A clash with a name already there (or the limit): the project's own wins.
      }
    }

    // Each type's fields and template (N2.7b), for the types this file made. A
    // file from before N2.7b names none: its types show every field.
    for (const type of pkg.taskTypes ?? []) {
      const typeId = madeTypes.get(type.ref)
      if (!typeId) continue
      const templateId = type.templateName
        ? (templateIds.get(type.templateName.toLocaleLowerCase()) ?? null)
        : null
      const shown = type.fieldRefs?.flatMap((fieldRef) => fieldIds.get(fieldRef)?.id ?? [])
      if (shown === undefined && templateId === null) continue
      try {
        planning.taskTypes.update(typeId, {
          ...(shown !== undefined ? { fieldIds: [...new Set(shown)] } : {}),
          ...(templateId ? { templateId } : {})
        })
      } catch {
        // Left as every field and no template, like a missing ref.
      }
    }

    // Documents and images are files beside the package: the importer adds them afterwards.
    const libraryRepository = new LibraryRepository(planning.database)
    const libraryIds: (string | null)[] = pkg.library.map(() => null)
    for (const [index, item] of pkg.library.entries()) {
      if (!PACKAGE_TEXT_KINDS.includes(item.kind)) continue
      const created = insertLibraryTextItem(libraryRepository, projectId, {
        kind: item.kind as 'brief' | 'guide' | 'note' | 'link',
        title: item.title,
        summary: item.summary,
        body: item.body,
        url: item.url ?? undefined,
        aiAccess: item.aiAccess ?? undefined,
        tags: item.tags
      })
      libraryIds[index] = created.id
    }

    // Whiteboards (D21) get fresh object ids, by the one rule paste and whiteboard files use.
    // Their pictures are files too: the importer shows them once it has added them.
    const whiteboards = new WhiteboardService(planning.database, libraryRepository, () => {})
    const boards: { id: string; objects: WhiteboardObjectInput[] }[] = []
    for (const [index, item] of pkg.library.entries()) {
      if (item.kind !== 'whiteboard' || !item.whiteboard) continue
      const given = item.whiteboard.objects
      // remapWhiteboardIds keeps the order, so old and new ids pair by position.
      const objects = remapWhiteboardIds(given, uuidv4)
      const newIds = new Map(given.map((object, at) => [object.id, objects[at].id]))
      const created = whiteboards.create(
        projectId,
        { title: item.title, objects },
        {
          summary: item.summary,
          tags: item.tags,
          ...(item.aiAccess ? { aiAccess: item.aiAccess } : {})
        }
      )
      libraryIds[index] = created.item.id
      boards.push({ id: created.item.id, objects })
      for (const picture of item.whiteboard.pictures) {
        const objectId = newIds.get(picture.objectId)
        if (!objectId) continue
        pendingPictures.push({
          whiteboardId: created.item.id,
          objectId,
          libraryIndex: picture.libraryIndex
        })
      }
    }

    // Links in texts and on whiteboard objects to the file's own items now point at the new
    // ones (N4.4a).
    if (pkg.linkIds) {
      const { linkIds } = pkg
      const pairs = (old: string[], made: (string | null | undefined)[]) =>
        new Map(
          old.flatMap((id, index) => (id && made[index] ? [[id, made[index]!] as const] : []))
        )
      const maps: ItemLinkIdMaps = {
        fromProjectId: linkIds.projectId,
        toProjectId: projectId,
        ids: {
          task: pairs(
            linkIds.tasks,
            pkg.tasks.map((task) => taskIds.get(task.ref))
          ),
          milestone: pairs(
            linkIds.milestones,
            pkg.milestones.map((milestone) => milestoneIds.get(milestone.ref))
          ),
          decision: pairs(linkIds.decisions, decisionIds),
          library: pairs(linkIds.library, libraryIds)
        }
      }
      planning.rewriteItemLinks(projectId, maps)
      for (const board of boards) {
        const changed = board.objects.flatMap((object): WhiteboardObjectInput[] => {
          if (object.link === null) return []
          const link = rewriteItemLinkUrl(object.link, BRAND.urlScheme, maps)
          return link === object.link ? [] : [{ ...object, link }]
        })
        for (let at = 0; at < changed.length; at += WHITEBOARD_LIMITS.upserts) {
          whiteboards.save(projectId, board.id, {
            upserts: changed.slice(at, at + WHITEBOARD_LIMITS.upserts),
            deletes: []
          })
        }
      }
    }
    // Status updates (N5.5) keep their health, note, author and times.
    if (withTimeEntries && pkg.statusUpdates && pkg.statusUpdates.length > 0) {
      planning.statusUpdates.importUpdates(
        projectId,
        pkg.statusUpdates.map((update) => ({
          health: update.health,
          note: update.note,
          authorKind: update.by === 'automation' ? 'automation' : 'human',
          authorPersonId:
            update.by === 'person' && update.personRef
              ? (personIds.get(update.personRef) ?? null)
              : null,
          postedAt: Date.parse(update.postedAt),
          editedAt: update.editedAt ? Date.parse(update.editedAt) : null
        }))
      )
    }
    // The budget and costs (N6.3a); a template brings planned costs only, dated from today.
    if (pkg.budget) planning.costs.importBudget(projectId, pkg.budget)
    // The hourly rate and default (N6.4), after the budget row they sit beside.
    if (pkg.billingSettings) planning.billing.importSettings(projectId, pkg.billingSettings)
    const costs = (pkg.costs ?? []).filter((cost) => withTimeEntries || cost.state === 'planned')
    let costIds: string[] = []
    if (costs.length > 0) {
      costIds = planning.costs.importCosts(
        projectId,
        costs.map((cost) => ({
          date: day(cost.date)!,
          amount: cost.amount,
          description: cost.description,
          category: cost.category ?? '',
          workItemId: cost.taskRef ? (taskIds.get(cost.taskRef) ?? null) : null,
          milestoneId: cost.milestoneRef ? (milestoneIds.get(cost.milestoneRef) ?? null) : null,
          state: cost.state
        }))
      )
    }
    // Contacts (N6.5) come with an exported project, never with a template:
    // matched by email (or name without one), the missing ones created.
    const contactsByRef = new Map<string, string>()
    if (withTimeEntries && pkg.contacts && pkg.contacts.length > 0) {
      const contactIds = planning.contacts.resolveForImport(pkg.contacts)
      pkg.contacts.forEach((contact, index) => contactsByRef.set(contact.ref, contactIds[index]))
      const byRef = contactsByRef
      planning.contacts.importLinks(
        projectId,
        (pkg.taskContacts ?? []).map((link) => ({
          workItemId: taskIds.get(link.taskRef)!,
          contactId: byRef.get(link.contactRef)!,
          role: link.role
        }))
      )
    }
    // The shopping list (N6.3b), in order. A template brings unbought items with
    // no supplier; a bought item keeps its paid cost, which came in with the costs.
    const shopping = (pkg.shopping ?? []).filter(
      (item) => withTimeEntries || item.costIndex === undefined
    )
    if (shopping.length > 0) {
      planning.shopping.importItems(
        projectId,
        shopping.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          unit: item.unit ?? '',
          estimate: item.estimate ?? null,
          contactId: item.supplierRef ? (contactsByRef.get(item.supplierRef) ?? null) : null,
          workItemId: item.taskRef ? (taskIds.get(item.taskRef) ?? null) : null,
          costId: item.costIndex !== undefined ? (costIds[item.costIndex] ?? null) : null
        }))
      )
    }
    // Baselines (N7.4) come with an exported project, never with a template.
    // An entry for an item no longer in the file gets an id of its own, so it
    // reads as gone in the new project as it did in the old one.
    if (withTimeEntries && pkg.baselines && pkg.baselines.length > 0) {
      const goneIds = new Map<string, string>()
      const itemId = (kind: 'task' | 'milestone', ref: string): string => {
        const known = kind === 'task' ? taskIds.get(ref) : milestoneIds.get(ref)
        if (known) return known
        const key = `${kind}:${ref}`
        if (!goneIds.has(key)) goneIds.set(key, uuidv4())
        return goneIds.get(key)!
      }
      planning.baselines.importBaselines(
        projectId,
        pkg.baselines.map((baseline) => ({
          name: baseline.name,
          savedAt: Date.parse(baseline.savedAt),
          entries: baseline.entries.map((entry) => ({
            kind: entry.kind,
            itemId: itemId(entry.kind, entry.ref),
            start: entry.start ?? null,
            due: entry.due ?? null
          }))
        }))
      )
    }
    // Saved views, their ref tokens pointed at the new records; a token for
    // something that did not come along is left out of the view.
    const viewRefIds: Record<ViewRefKind, (ref: string) => string | undefined> = {
      person: (ref) => personIds.get(ref),
      goal: (ref) => goalIds.get(ref),
      milestone: (ref) => milestoneIds.get(ref),
      subproject: (ref) => subprojectIds.get(ref),
      iteration: (ref) => iterationIds.get(ref),
      type: (ref) => typeIds.get(ref),
      field: (ref) => fieldIds.get(ref)?.id,
      option: (ref) => optionIds.get(ref),
      column: (ref) => columnIds.get(ref)?.id,
      contact: (ref) => contactsByRef.get(ref),
      task: (ref) => taskIds.get(ref)
    }
    const viewIds = (pkg.views ?? []).map((view) => {
      const config = viewFromPackage(view, (kind, ref) => viewRefIds[kind](ref))
      return view.default
        ? planning.views.setDefault(projectId, view.viewType, config).id
        : planning.views.create(projectId, { name: view.name, viewType: view.viewType, config }).id
    })
    // The Overview's shortcuts (N5.2a), pointed at the new items. Documents and
    // images are added later by the file importer, so their shortcuts stay behind.
    if (pkg.pins) {
      const made: Record<string, (string | null | undefined)[]> = {
        task: pkg.tasks.map((task) => taskIds.get(task.ref)),
        milestone: pkg.milestones.map((milestone) => milestoneIds.get(milestone.ref)),
        decision: decisionIds,
        library: libraryIds,
        view: viewIds.map((id, index) => (pkg.views![index].default ? null : id))
      }
      planning.pins.importOverviewPins(
        projectId,
        pkg.pins.flatMap((pin): { kind: PinKind; targetId: string }[] => {
          if (pin.kind === 'project-view') return [{ kind: pin.kind, targetId: pin.viewId }]
          const targetId = made[pin.kind][pin.index]
          if (!targetId) return []
          return [{ kind: pin.kind === 'view' ? 'saved-view' : pin.kind, targetId }]
        })
      )
    }
    if (importBatch) batches.finish(importBatch.id, pkg.tasks.length, Date.now())
    return people.created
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
   * cleared); P6.1's full export builds on the `export` kind. Like a written
   * file or template, a package too large to import again is refused.
   */
  exportProjectAsPackage(
    projectId: string,
    options: ExportPackageOptions,
    today = todayIsoDate()
  ): ProjectPackage {
    const { pkg } = this.buildPackage(projectId, options, today)
    refuseUnimportable(pkg)
    return pkg
  }

  /**
   * A full export (P6.1, one file since D29): `<name>.ostler-project`, a zip
   * holding `project.json` (the package, kind `export`) and `library/` (the
   * original files), the layout an export folder had. Nothing is written
   * anywhere but `filePath`.
   */
  exportProjectFile(
    projectId: string,
    filePath: string,
    options: { comments?: boolean; password?: string } = {}
  ): { filePath: string; taskCount: number; fileCount: number } {
    const password = options.password
    if (
      password !== undefined &&
      (typeof password !== 'string' || password.length < MIN_FILE_PASSWORD_LENGTH)
    )
      throw new Error(t('errors:protectedFile.passwordTooShort', { min: MIN_FILE_PASSWORD_LENGTH }))
    const { pkg, files } = this.buildPackage(projectId, {
      kind: 'export',
      relativeDates: false,
      include: { comments: options.comments !== false }
    })
    refuseUnimportable(pkg)
    const sources = [
      { name: 'project.json', text: `${JSON.stringify(pkg, null, 2)}\n` },
      ...files.map((entry) => ({ name: entry.file, filePath: entry.sourcePath }))
    ]
    if (password === undefined) {
      writeProjectArchive(filePath, sources)
    } else {
      // Protected (N45): the plain zip is written under the data folder, encrypted to the chosen file, then removed.
      const plain = path.join(this.temporaryExportFolder(), `${uuidv4()}.zip`)
      try {
        writeProjectArchive(plain, sources)
        encryptProjectFile(plain, filePath, password)
      } finally {
        fs.rmSync(plain, { force: true })
      }
    }
    return { filePath, taskCount: pkg.tasks.length, fileCount: files.length }
  }

  private temporaryExportFolder(): string {
    const folder = path.join(this.deps.dataDir, 'temp', 'exports')
    fs.mkdirSync(folder, { recursive: true })
    return folder
  }

  /**
   * The project file written to a new path under the data folder, for the
   * automation API to send; the caller removes it once sent.
   */
  exportProjectTemporaryFile(
    projectId: string,
    options: { comments?: boolean; password?: string } = {}
  ): string {
    const filePath = path.join(this.temporaryExportFolder(), `${uuidv4()}.ostler-project`)
    this.exportProjectFile(projectId, filePath, options)
    return filePath
  }

  private buildPackage(
    projectId: string,
    options: ExportPackageOptions,
    today = todayIsoDate()
  ): { pkg: ProjectPackage; files: ExportedLibraryFile[] } {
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
      comments: !template && (options.include?.comments ?? true),
      taskTemplates: options.include?.taskTemplates ?? true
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
            // Its measure (N5.6a), dates relative in a template; check-ins never in one.
            const checkIns = template ? [] : planning.goalCheckIns.list(goal.id)
            return {
              ref,
              title: goal.title,
              outcome: goal.outcome,
              status: goal.status,
              ...(goal.measure
                ? {
                    measure: {
                      ...goal.measure,
                      startDate: day(goal.measure.startDate)!,
                      targetDate: day(goal.measure.targetDate)!
                    }
                  }
                : {}),
              ...(checkIns.length > 0
                ? {
                    checkIns: checkIns.map((checkIn) => ({
                      date: checkIn.date,
                      value: checkIn.value,
                      note: checkIn.note,
                      recordedAt: new Date(checkIn.recordedAt).toISOString()
                    }))
                  }
                : {})
            }
          })
      : []
    // Rounds (N5.7a): a template carries one round of each series, its latest,
    // with its tasks and its rule; earlier rounds and their tasks stay behind.
    const allMilestones = include.milestones ? planning.listMilestones(projectId) : []
    const earlierRounds = new Set(
      template ? allMilestones.flatMap((milestone) => milestone.previousRoundId ?? []) : []
    )
    // Workstreams, in the project's order; archived ones stay behind.
    const keptSubprojects = planning.subprojects
      .list(projectId)
      .filter((subproject) => subproject.archivedAt === null)
    const subprojectRefs = new Map(
      keptSubprojects.map((subproject, index) => [subproject.id, `s${index + 1}`])
    )
    const subprojectRefOf = (id: string | null | undefined) =>
      id ? subprojectRefs.get(id) : undefined
    const milestoneRefs = new Map<string, string>()
    const keptMilestones = allMilestones
      .filter((milestone) => !earlierRounds.has(milestone.id))
      .sort(byOrder(idsInOrder('planning_milestones')))
    keptMilestones.forEach((milestone, index) => milestoneRefs.set(milestone.id, `m${index + 1}`))
    const milestones = keptMilestones.map((milestone): PackageMilestone => {
      const previousRoundRef =
        !template && milestone.previousRoundId
          ? milestoneRefs.get(milestone.previousRoundId)
          : undefined
      const roundStart = milestone.roundStart ? day(milestone.roundStart) : null
      const subprojectRef = subprojectRefOf(milestone.subprojectId)
      return {
        ref: milestoneRefs.get(milestone.id)!,
        goalRef: milestone.goalId ? (goalRefs.get(milestone.goalId) ?? null) : null,
        name: milestone.name,
        outcome: milestone.outcome,
        targetDate: day(milestone.targetDate),
        successCriteria: milestone.successCriteria,
        status: template ? 'planned' : milestone.status,
        ...(milestone.repeat
          ? { repeat: { ...milestone.repeat, nextStart: day(milestone.repeat.nextStart)! } }
          : {}),
        ...(roundStart ? { roundStart } : {}),
        ...(previousRoundRef ? { previousRoundRef } : {}),
        ...(subprojectRef ? { subprojectRef } : {})
      }
    })

    // Task types (N2.7a), in the project's order: a template keeps them all.
    const typeRefs = new Map<string, string>()
    const projectTypes = planning.taskTypes.list(projectId)
    const taskTypes: PackageTaskType[] = projectTypes.map((type, index) => {
      const ref = `y${index + 1}`
      typeRefs.set(type.id, ref)
      return { ref, name: type.name, icon: type.icon, color: type.color }
    })
    /**
     * Each type's fields by ref and its template by name (N2.7b), once the
     * fields and templates have refs. A template that does not travel (every
     * project's, or task templates left out) is left off.
     */
    const withTypeSettings = (types: PackageTaskType[]): PackageTaskType[] =>
      types.map((entry, index) => {
        const type = projectTypes[index]
        const template = type.templateId
          ? taskTemplates.find((_saved, i) => travellingTemplateIds[i] === type.templateId)
          : undefined
        return {
          ...entry,
          ...(type.fieldIds
            ? { fieldRefs: type.fieldIds.flatMap((id) => fieldRefs.get(id) ?? []) }
            : {}),
          ...(template ? { templateName: template.name } : {})
        }
      })

    // Iterations (R6.1): a template keeps the unfinished ones, as planned.
    const iterationRefs = new Map<string, string>()
    const iterations: PackageIteration[] = include.milestones
      ? planning.iterations
          .list(projectId)
          .filter((iteration) => !template || iteration.status !== 'finished')
          .map((iteration, index) => {
            const ref = `i${index + 1}`
            iterationRefs.set(iteration.id, ref)
            const summary = iteration.summary
            return {
              ref,
              name: iteration.name,
              startDate: day(iteration.startDate)!,
              endDate: day(iteration.endDate)!,
              goal: iteration.goal,
              status: template ? 'planned' : iteration.status,
              summary:
                !template && summary
                  ? {
                      doneCount: summary.doneCount,
                      doneEstimate: summary.doneEstimate,
                      carriedCount: summary.carriedCount,
                      carriedEstimate: summary.carriedEstimate,
                      carryOver: summary.carryOver
                    }
                  : null
            }
          })
      : []

    const items = include.tasks
      ? // In the manual order (D31), which the file keeps. Won't-do tasks
        // (N1.2) are records too: they travel, marked, after the live ones.
        [
          ...planning.listWorkItems(projectId),
          ...planning
            .listWorkItems(projectId, 'archived')
            .filter((item) => item.resolution === 'wont-do')
        ].filter((item) => !item.milestoneId || !earlierRounds.has(item.milestoneId))
      : []
    const taskRefs = new Map(items.map((item, index) => [item.id, `t${index + 1}`]))

    // Custom fields (R2.2): every definition, and each task's values by ref.
    const fieldRefs = new Map<string, string>()
    const optionRefs = new Map<string, string>()
    const packageFields: PackageField[] = planning.listFields(projectId).map((field, index) => {
      const ref = `f${index + 1}`
      fieldRefs.set(field.id, ref)
      return {
        ref,
        name: field.name,
        type: field.type,
        options: field.options.map((option, optionIndex) => {
          const optionRef = `o${optionIndex + 1}`
          optionRefs.set(option.id, optionRef)
          return { ref: optionRef, name: option.name, color: option.color || null }
        }),
        ...(field.aiInstruction ? { aiInstruction: field.aiInstruction } : {})
      }
    })
    const fieldDefs = new Map(planning.listFields(projectId).map((field) => [field.id, field]))
    /**
     * Values by field id as values by field ref. A task template's (N2.1)
     * dates are relative already, and a value its field no longer takes is
     * left out, as the template would drop it when used.
     */
    const packageValues = (
      given: PlanningFieldValues,
      date: (value: string) => PackageDate | null = day
    ): PackageTask['fieldValues'] => {
      const values: Record<string, PackageFieldValue> = {}
      for (const [fieldId, value] of Object.entries(given)) {
        const ref = fieldRefs.get(fieldId)
        const field = fieldDefs.get(fieldId)
        if (!ref || !field) continue
        if (field.type === 'choice') {
          const optionRef = optionRefs.get(String(value))
          if (optionRef) values[ref] = optionRef
        } else if (field.type === 'choices') {
          if (!Array.isArray(value)) continue
          const refs = value.flatMap((id) => optionRefs.get(id) ?? [])
          if (refs.length > 0) values[ref] = refs
        } else if (field.type === 'date') {
          const shifted = typeof value === 'string' ? date(value) : null
          if (shifted) values[ref] = shifted
        } else if (
          (field.type === 'text' && typeof value === 'string') ||
          (field.type === 'number' && typeof value === 'number') ||
          (field.type === 'checkbox' && value === true)
        )
          values[ref] = value
      }
      return Object.keys(values).length > 0 ? values : undefined
    }
    const personRefs = new Map<string, string>()
    const personRef = (personId: string | null): string | null => {
      if (!personId || !include.people) return null
      if (!personRefs.has(personId)) personRefs.set(personId, `p${personRefs.size + 1}`)
      return personRefs.get(personId)!
    }
    const subprojects = keptSubprojects.map((subproject): PackageSubproject => ({
      ref: subprojectRefs.get(subproject.id)!,
      name: subproject.name,
      description: subproject.description,
      color: subproject.color,
      ...(subproject.icon ? { icon: subproject.icon } : {}),
      leadRef: personRef(subproject.leadId),
      memberRefs: subproject.memberIds.flatMap((id) => personRef(id) ?? []),
      status: subproject.status
    }))
    // The project's own columns (MOP-26) by ref, for the tasks in them.
    const columns = planning.columns.get(projectId)
    const columnRefs = new Map(
      customColumns(columns).map((column, index) => [column.id, `column-${index + 1}`])
    )
    const tasks: PackageTask[] = items.map((item) => {
      const task = this.exportTask(item, taskRefs, {
        template,
        milestoneRef: item.milestoneId ? (milestoneRefs.get(item.milestoneId) ?? null) : null,
        assigneeRef: personRef(item.assigneeId),
        personRef,
        day
      })
      const fieldValues = packageValues(item.fieldValues ?? {})
      const iterationRef = item.iterationId ? iterationRefs.get(item.iterationId) : undefined
      const withIteration = iterationRef ? { ...task, iterationRef } : task
      const typeRef = item.typeId ? typeRefs.get(item.typeId) : undefined
      const typed = typeRef ? { ...withIteration, typeRef } : withIteration
      const subprojectRef = subprojectRefOf(item.subprojectId)
      const withType = subprojectRef ? { ...typed, subprojectRef } : typed
      // The task of the earlier round it came from (N5.7a), when that is in the file too.
      const roundSourceRef =
        !template && item.roundSourceId ? taskRefs.get(item.roundSourceId) : undefined
      const withRoundSource = roundSourceRef ? { ...withType, roundSourceRef } : withType
      const columnRef = customColumnOf(item, columns) ? columnRefs.get(item.columnId!) : undefined
      const withRound = columnRef ? { ...withRoundSource, columnRef } : withRoundSource
      // Which of those values Ostler AI filled (N8.4), with the text they came from.
      const aiFills: NonNullable<PackageTask['aiFills']> = {}
      for (const [fieldId, fill] of Object.entries(item.fieldFills ?? {})) {
        const ref = fieldRefs.get(fieldId)
        if (
          ref &&
          fieldValues?.[ref] !== undefined &&
          fill.filledBy === 'ostler-ai' &&
          fill.sourceHash
        )
          aiFills[ref] = { sourceHash: fill.sourceHash }
      }
      const withValues = fieldValues ? { ...withRound, fieldValues } : withRound
      return Object.keys(aiFills).length > 0 ? { ...withValues, aiFills } : withValues
    })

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

    // Billings (N6.4), by ref, with the totals they kept; a template carries none.
    const billingRefs = new Map<string, string>()
    const billings: PackageBilling[] = template
      ? []
      : planning.billing
          .listBillings(projectId)
          .reverse()
          .map((billing, index) => {
            const ref = `b${index + 1}`
            billingRefs.set(billing.id, ref)
            return {
              ref,
              from: billing.from,
              to: billing.to,
              markedAt: new Date(billing.markedAt).toISOString(),
              entryCount: billing.entryCount,
              billableSeconds: billing.billableSeconds,
              hourlyRate: billing.hourlyRate,
              amount: billing.amount,
              currency: billing.currency
            }
          })
    // Contacts (N6.5): only those the file's tasks name, by ref; a template carries none.
    const contactRefs = new Map<string, string>()
    const contacts: PackageContact[] = []
    const taskContacts: PackageTaskContact[] = []
    if (!template) {
      for (const link of planning.contacts.linksForProject(projectId)) {
        const taskRef = taskRefs.get(link.workItemId)
        if (!taskRef) continue
        let contactRef = contactRefs.get(link.contactId)
        if (!contactRef) {
          const contact = planning.contacts.get(link.contactId)
          contactRef = `c${contactRefs.size + 1}`
          contactRefs.set(contact.id, contactRef)
          contacts.push({
            ref: contactRef,
            name: contact.name,
            organisation: contact.organisation,
            role: contact.role,
            phones: contact.phones,
            emails: contact.emails,
            website: contact.website,
            address: contact.address,
            notes: contact.notes
          })
        }
        taskContacts.push({ taskRef, contactRef, role: link.role })
      }
    }
    // The hourly rate and default (N6.4); a template carries these too.
    const billingSettings: PackageBillingSettings | null = (({ hourlyRate, newTimeBillable }) =>
      hourlyRate !== null || newTimeBillable ? { hourlyRate, newTimeBillable } : null)(
      planning.billing.getSettings(projectId)
    )

    // Finished time entries (R2.3); a template carries none.
    const timeEntries: PackageTimeEntry[] = template
      ? []
      : planning.time
          .listForProject(projectId)
          .filter((entry) => entry.durationSeconds !== null && taskRefs.has(entry.workItemId))
          .map((entry) => ({
            taskRef: taskRefs.get(entry.workItemId)!,
            personRef: personRef(entry.personId),
            startedAt: new Date(entry.startedAt).toISOString(),
            durationSeconds: entry.durationSeconds!,
            note: entry.note,
            source: entry.source,
            ...(entry.billable ? { billable: true } : {}),
            ...(entry.billingId && billingRefs.has(entry.billingId)
              ? { billingRef: billingRefs.get(entry.billingId) }
              : {})
          }))

    // GitHub links (R4.4), without their cached title and state; a template carries none.
    const githubLinks: PackageGithubLink[] = template
      ? []
      : planning.githubLinks
          .listForProject(projectId)
          .filter((link) => taskRefs.has(link.workItemId))
          .map((link) => ({ taskRef: taskRefs.get(link.workItemId)!, url: link.url }))

    // Links between tasks (N2.4), both ends in the file; a template carries none.
    const taskLinks: PackageTaskLink[] = template
      ? []
      : planning
          .listProjectLinks(projectId)
          .filter((link) => taskRefs.has(link.fromWorkItemId) && taskRefs.has(link.toWorkItemId))
          .map((link) => ({
            fromRef: taskRefs.get(link.fromWorkItemId)!,
            toRef: taskRefs.get(link.toWorkItemId)!,
            kind: link.kind
          }))

    // Rules (R6.2); a template carries none. One naming something the file
    // leaves out (people, milestones) is left out too.
    const rules: PackageRule[] = template
      ? []
      : planning.rules.list(projectId).flatMap((rule) => {
          const column = (id: string) => columnRefs.get(id)
          const swapped = swapRuleRefs(rule, {
            person: (id) => personRef(id) ?? undefined,
            milestone: (id) => milestoneRefs.get(id),
            column,
            field: (fieldId, value) => {
              const ref = fieldRefs.get(fieldId)
              const field = fieldDefs.get(fieldId)
              if (!ref || !field) return undefined
              if (field.type === 'choice') {
                const optionRef = optionRefs.get(String(value))
                return optionRef ? { fieldId: ref, value: optionRef } : undefined
              }
              if (field.type === 'choices' && Array.isArray(value)) {
                const refs = value.map((id) => optionRefs.get(String(id)))
                return refs.every((entry) => entry !== undefined)
                  ? { fieldId: ref, value: refs as string[] }
                  : undefined
              }
              return { fieldId: ref, value }
            }
          })
          return swapped
            ? [
                {
                  name: rule.name,
                  enabled: rule.enabled,
                  trigger: swapTriggerColumn(rule.trigger, column),
                  ...swapped
                }
              ]
            : []
        })

    // Status updates (N5.5), oldest first, with who posted them; a template carries none.
    const statusUpdates: PackageStatusUpdate[] = template
      ? []
      : planning.statusUpdates.stored(projectId).map((update) => ({
          health: update.health,
          note: update.note,
          by: update.authorKind === 'automation' ? 'automation' : 'person',
          ...(update.authorKind === 'human' ? { personRef: personRef(update.authorPersonId) } : {}),
          postedAt: new Date(update.postedAt).toISOString(),
          ...(update.editedAt !== null ? { editedAt: new Date(update.editedAt).toISOString() } : {})
        }))

    // The budget and costs (N6.3a); a template carries planned costs only, dates relative.
    const budget: PackageBudget | null = planning.costs.hasBudget(projectId)
      ? (({ amount, currency }) => ({ amount, currency }))(planning.costs.getBudget(projectId))
      : null
    const costRows = planning.costs.list(projectId, template ? { state: 'planned' } : {})
    const costs: PackageCost[] = costRows.map((cost) => ({
      date: day(cost.date)!,
      amount: cost.amount,
      description: cost.description,
      ...(cost.category ? { category: cost.category } : {}),
      ...(cost.workItemId && taskRefs.has(cost.workItemId)
        ? { taskRef: taskRefs.get(cost.workItemId) }
        : {}),
      ...(cost.milestoneId && milestoneRefs.has(cost.milestoneId)
        ? { milestoneRef: milestoneRefs.get(cost.milestoneId) }
        : {}),
      state: cost.state
    }))
    // The shopping list (N6.3b): a bought item points at its paid cost by place;
    // a template carries unbought items only, with no supplier.
    const costIndex = new Map(costRows.map((cost, index) => [cost.id, index]))
    const shopping: PackageShoppingItem[] = planning.shopping
      .list(projectId)
      .filter((item) => !template || item.costId === null)
      .map((item) => {
        let supplierRef: string | undefined
        if (!template && item.contactId) {
          supplierRef = contactRefs.get(item.contactId)
          if (!supplierRef) {
            const contact = planning.contacts.get(item.contactId)
            supplierRef = `c${contactRefs.size + 1}`
            contactRefs.set(contact.id, supplierRef)
            contacts.push({
              ref: supplierRef,
              name: contact.name,
              organisation: contact.organisation,
              role: contact.role,
              phones: contact.phones,
              emails: contact.emails,
              website: contact.website,
              address: contact.address,
              notes: contact.notes
            })
          }
        }
        const bought = item.costId !== null ? costIndex.get(item.costId) : undefined
        return {
          name: item.name,
          quantity: item.quantity,
          ...(item.unit ? { unit: item.unit } : {}),
          ...(item.estimate !== null ? { estimate: item.estimate } : {}),
          ...(supplierRef ? { supplierRef } : {}),
          ...(item.workItemId && taskRefs.has(item.workItemId)
            ? { taskRef: taskRefs.get(item.workItemId) }
            : {}),
          ...(bought !== undefined ? { costIndex: bought } : {})
        }
      })

    // Baselines (N7.4), newest first; never in a template. An item no longer
    // in the file keeps its entry under a ref of its own (`gone1`), so the
    // new project reads it as gone.
    const goneRefs = new Map<string, string>()
    const entryRef = (kind: 'task' | 'milestone', id: string): string => {
      const known = kind === 'task' ? taskRefs.get(id) : milestoneRefs.get(id)
      if (known) return known
      const key = `${kind}:${id}`
      if (!goneRefs.has(key)) goneRefs.set(key, `gone${goneRefs.size + 1}`)
      return goneRefs.get(key)!
    }
    const baselines: PackageBaseline[] = template
      ? []
      : planning.baselines.list(projectId).map((summary) => {
          const baseline = planning.baselines.get(projectId, summary.id)
          return {
            name: baseline.name,
            savedAt: new Date(baseline.savedAt).toISOString(),
            entries: baseline.entries.map((entry) => ({
              kind: entry.kind,
              ref: entryRef(entry.kind, entry.itemId),
              ...(entry.start ? { start: entry.start } : {}),
              ...(entry.due ? { due: entry.due } : {})
            }))
          }
        })

    const peopleRepository = new PeopleRepository(db)

    // The project's own task templates (N2.1), the assignee and field values by
    // ref beside each body. Their dates are relative already.
    const travellingTemplateIds = include.taskTemplates
      ? planning.taskTemplates.listOwn(projectId).map((saved) => saved.id)
      : []
    const taskTemplates: PackageTaskTemplate[] = include.taskTemplates
      ? planning.taskTemplates.listOwn(projectId).map((saved) => {
          const assigneeId = saved.body.assigneeId
          const assigneeRef =
            assigneeId && peopleRepository.get(assigneeId) ? personRef(assigneeId) : null
          const fieldValues = packageValues(saved.body.fieldValues, (value) =>
            isRelativeDate(value) ? value : null
          )
          // Checklist items' people by ref too (N2.2); the body keeps their dates.
          const checklistAssigneeRefs: Record<string, string> = {}
          const details = (saved.body.checklistDetails ?? []).flatMap((detail) => {
            const ref =
              detail.assigneeId && peopleRepository.get(detail.assigneeId)
                ? personRef(detail.assigneeId)
                : null
            if (ref) checklistAssigneeRefs[detail.text] = ref
            return detail.dueDate ? [{ ...detail, assigneeId: null }] : []
          })
          return {
            name: saved.name,
            body: {
              ...saved.body,
              checklistDetails: details.length > 0 ? details : undefined,
              assigneeId: null,
              fieldValues: {}
            },
            assigneeRef,
            // A playbook (N9.6b) travels as one; its agent part is in the body.
            ...(saved.playbook ? { playbook: true } : {}),
            ...(Object.keys(checklistAssigneeRefs).length > 0 ? { checklistAssigneeRefs } : {}),
            ...(fieldValues ? { fieldValues } : {})
          }
        })
      : []

    // Saved views, before the people: a person a view names travels with it.
    const viewTokens = new Map<string, string>()
    const addTokens = (kind: ViewRefKind, refs: Map<string, string>) =>
      refs.forEach((ref, id) => viewTokens.set(id, `#${kind}.${ref}`))
    addTokens('goal', goalRefs)
    addTokens('milestone', milestoneRefs)
    addTokens('subproject', subprojectRefs)
    addTokens('iteration', iterationRefs)
    addTokens('type', typeRefs)
    addTokens('field', fieldRefs)
    addTokens('column', columnRefs)
    addTokens('contact', contactRefs)
    addTokens('task', taskRefs)
    for (const field of planning.listFields(projectId))
      for (const option of field.options)
        viewTokens.set(option.id, `#option.${fieldRefs.get(field.id)}/${optionRefs.get(option.id)}`)
    const savedViews = planning.views.list(projectId)
    const views: PackageView[] = savedViews.map((view) =>
      viewToPackage(view, (id) => {
        const token = viewTokens.get(id)
        if (token !== undefined) return token
        const ref = peopleRepository.get(id) ? personRef(id) : null
        return ref ? `#person.${ref}` : undefined
      })
    )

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

    const decisionRecords = include.decisions
      ? planning.listDecisions(projectId).sort(byOrder(idsInOrder('planning_decisions')))
      : []
    const decisions = include.decisions
      ? decisionRecords.map((decision) => ({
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

    // A template carries text items and whiteboards; a full export also lists its files,
    // which `exportProjectFile` packs into `library/` beside the package.
    const files: ExportedLibraryFile[] = []
    const usedNames = new Set<string>()
    const libraryItemIds: string[] = []
    const boardObjects = new WhiteboardRepository(db)
    // Each whiteboard's image objects and the pictures they show, by the board's place in the file.
    const boardPictures = new Map<number, { objectId: string; imageItemId: string }[]>()
    const library: PackageLibraryItem[] = include.library
      ? new LibraryRepository(db)
          .listItems(projectId, { includeArchived: false }, null)
          .filter(
            (item): item is typeof item & { kind: PackageLibraryItem['kind'] } =>
              PACKAGE_TEXT_KINDS.includes(item.kind) ||
              item.kind === 'whiteboard' ||
              (!template && item.file !== null && this.deps.libraryFilePath !== undefined)
          )
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title))
          .flatMap((item): PackageLibraryItem[] => {
            if (item.kind === 'whiteboard') {
              // In the file an image object names its picture only through `pictures` (D21).
              const shown: { objectId: string; imageItemId: string }[] = []
              const objects = boardObjects.listObjects(item.id).map((stored) => {
                const object = cleanWhiteboardObject(stored)
                if (object.kind !== 'image') return object
                if (object.data.imageItemId !== null)
                  shown.push({ objectId: object.id, imageItemId: object.data.imageItemId })
                return { ...object, data: { ...object.data, imageItemId: null } }
              })
              boardPictures.set(libraryItemIds.length, shown)
              libraryItemIds.push(item.id)
              return [
                {
                  kind: item.kind,
                  title: item.title,
                  summary: item.summary,
                  body: '',
                  url: null,
                  aiAccess: item.aiAccess,
                  tags: item.tags,
                  file: null,
                  whiteboard: { objects, pictures: [] }
                }
              ]
            }
            let file: string | null = null
            if (!PACKAGE_TEXT_KINDS.includes(item.kind)) {
              let sourcePath: string
              try {
                sourcePath = this.deps.libraryFilePath!(projectId, item.id)
              } catch {
                return [] // The stored file is missing: nothing to carry.
              }
              file = `library/${uniqueFileName(item.file!.fileName, usedNames)}`
              files.push({ file, sourcePath })
            }
            libraryItemIds.push(item.id)
            return [
              {
                kind: item.kind,
                title: item.title,
                summary: item.summary,
                body: item.body,
                url: item.url,
                aiAccess: item.aiAccess,
                tags: item.tags,
                file
              }
            ]
          })
      : []
    // A picture travels when its image is in this file; a template carries none (D21).
    const placeInLibrary = new Map(libraryItemIds.map((id, index) => [id, index]))
    for (const [index, shown] of boardPictures) {
      const board = library[index].whiteboard as PackageWhiteboard
      library[index].whiteboard = template
        ? templateWhiteboard(board)
        : {
            objects: board.objects,
            pictures: shown.flatMap(({ objectId, imageItemId }) => {
              const libraryIndex = placeInLibrary.get(imageItemId)
              return libraryIndex !== undefined && library[libraryIndex].kind === 'image'
                ? [{ objectId, libraryIndex }]
                : []
            })
          }
    }

    // The Board's column names, hidden and own columns (R2.4, MOP-26), when not the standard ones.
    const custom = customColumns(columns).map((column) => ({
      ref: columnRefs.get(column.id)!,
      name: column.name,
      countsAs: column.countsAs,
      ...(column.hidden ? { hidden: true } : {})
    }))
    const hasColumns =
      Object.keys(columns.names).length > 0 || columns.hidden.length > 0 || custom.length > 0

    // The ids links in texts name (N4.4a), only when some text holds a link.
    const schemes = [`${BRAND.urlScheme}://`, `${LEGACY_NAMES.urlScheme}://`]
    const linked = [
      ...tasks.map((task) => task.description),
      ...comments.map((comment) => comment.body),
      ...decisions.flatMap((d) => [d.context, d.decision, d.alternatives, d.consequences]),
      ...library.flatMap((item) => [item.summary, item.body]),
      ...library.flatMap((item) => item.whiteboard?.objects.flatMap((o) => o.link ?? []) ?? [])
    ].some((text) => schemes.some((scheme) => text.includes(scheme)))
    const milestoneIdList = keptMilestones.map((milestone) => milestone.id)
    const linkIds: PackageLinkIds | null = linked
      ? {
          projectId,
          tasks: items.map((item) => item.id),
          milestones: milestoneIdList,
          decisions: decisionRecords.map((decision) => decision.id),
          library: libraryItemIds
        }
      : null

    // The Overview's shortcuts (N5.2a), by their items' places in this file.
    // Sidebar pins are the person's.
    const placeOf: Record<string, string[]> = {
      task: items.map((item) => item.id),
      milestone: milestoneIdList,
      decision: decisionRecords.map((decision) => decision.id),
      library: libraryItemIds,
      'saved-view': savedViews.map((view) => view.id)
    }
    const pins: PackagePin[] = planning.pins
      .overviewPins(projectId)
      .flatMap((pin): PackagePin[] => {
        if (pin.kind === 'project-view') return [{ kind: 'project-view', viewId: pin.targetId }]
        // Goals of one's own (N5.6b) never travel; they pin to the sidebar only anyway.
        if (pin.kind === 'personal-goal') return []
        const index = placeOf[pin.kind].indexOf(pin.targetId)
        if (index === -1) return []
        return [{ kind: pin.kind === 'saved-view' ? 'view' : pin.kind, index }]
      })

    const pkg: ProjectPackage = {
      format: PROJECT_PACKAGE_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      app: { name: BRAND.name, version: this.deps.appVersion },
      template: template ? { description: 'Saved from a project.', icon: 'file' } : null,
      project: {
        name: project.name,
        color: project.color || null,
        estimateUnit: project.estimateUnit ?? 'points',
        ...(project.icon ? { icon: project.icon } : {}),
        ...(!template && project.taskPrefix ? { taskPrefix: project.taskPrefix } : {})
      },
      people,
      labels,
      ...(packageFields.length > 0 ? { fields: packageFields } : {}),
      goals,
      milestones,
      ...(subprojects.length > 0 ? { subprojects } : {}),
      ...(iterations.length > 0 ? { iterations } : {}),
      ...(taskTypes.length > 0 ? { taskTypes: withTypeSettings(taskTypes) } : {}),
      ...(rules.length > 0 ? { rules } : {}),
      tasks,
      decisions,
      comments,
      ...(timeEntries.length > 0 ? { timeEntries } : {}),
      ...(githubLinks.length > 0 ? { githubLinks } : {}),
      ...(taskLinks.length > 0 ? { taskLinks } : {}),
      ...(hasColumns
        ? {
            columns: {
              names: columns.names,
              hidden: columns.hidden,
              ...(custom.length > 0 ? { custom } : {})
            }
          }
        : {}),
      library,
      ...(taskTemplates.length > 0 ? { taskTemplates } : {}),
      ...(linkIds ? { linkIds } : {}),
      ...(pins.length > 0 ? { pins } : {}),
      ...(views.length > 0 ? { views } : {}),
      ...(statusUpdates.length > 0 ? { statusUpdates } : {}),
      ...(budget ? { budget } : {}),
      ...(costs.length > 0 ? { costs } : {}),
      ...(billingSettings ? { billingSettings } : {}),
      ...(billings.length > 0 ? { billings } : {}),
      ...(contacts.length > 0 ? { contacts, taskContacts } : {}),
      ...(shopping.length > 0 ? { shopping } : {}),
      ...(baselines.length > 0 ? { baselines } : {})
    }
    return { pkg, files }
  }

  private exportTask(
    item: PlanningWorkItem,
    taskRefs: Map<string, string>,
    context: {
      template: boolean
      milestoneRef: string | null
      assigneeRef: string | null
      personRef: (personId: string | null) => string | null
      day: (value: string | null) => PackageDate | null
    }
  ): PackageTask {
    const details = new Map((item.checklistDetails ?? []).map((detail) => [detail.text, detail]))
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
      checklist: item.acceptanceCriteria.map((text) => {
        const detail = details.get(text)
        const dueDate = context.day(detail?.dueDate ?? null)
        const assigneeRef = context.personRef(detail?.assigneeId ?? null)
        return {
          text,
          checked: !context.template && item.checkedCriteria.includes(text),
          ...(dueDate !== null ? { dueDate } : {}),
          ...(assigneeRef !== null ? { assigneeRef } : {})
        }
      }),
      assigneeRef: context.assigneeRef,
      startDate: context.day(item.startDate),
      dueDate: context.day(item.targetDate),
      estimate: item.estimate,
      dependsOnRefs: item.dependencyIds.flatMap((id) =>
        taskRefs.has(id) ? [taskRefs.get(id)!] : []
      ),
      ...packageDependsOnLinks(item, taskRefs),
      recurrence: recurrence
        ? {
            rule: recurrence.rule,
            endsOn: context.day(recurrence.endsOn),
            remaining: recurrence.remaining,
            ...(recurrence.rotation
              ? {
                  rotationRefs: recurrence.rotation.map((id) => context.personRef(id)!),
                  nextIndex: recurrence.nextIndex
                }
              : {}),
            ...(recurrence.goToAgents ? { goToAgents: true as const } : {})
          }
        : null,
      ...(item.showFrom ? { showFrom: context.day(item.showFrom)! } : {}),
      ...(item.someday ? { someday: true } : {}),
      ...(item.impact ? { impact: item.impact } : {}),
      ...(item.effort ? { effort: item.effort } : {}),
      // Its number (N9.8a) travels in a project file, never in a template.
      ...(!context.template && item.number ? { number: item.number } : {}),
      ...(item.resolution
        ? {
            resolution: item.resolution,
            ...(item.resolutionReason ? { resolutionReason: item.resolutionReason } : {})
          }
        : {})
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
    if (!checked.ok)
      throw new Error(t('errors:projectPackageService.templateCantUsed', { error: checked.error }))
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
    refuseUnimportable(pkg)
    const id = uuidv4()
    this.writeSaved(id, pkg)
    return summaryOf(id, 'saved', pkg)
  }

  /**
   * "Import template…" (P6.1): a package file, checked in full, kept as a
   * saved template. Like any template it carries text and whiteboards only: no
   * comments, no Library files and no pictures on its whiteboards (D21).
   */
  importTemplate(json: unknown): ProjectTemplateSummary {
    const checked = validateProjectPackage(json)
    if (!checked.ok) throw new Error(checked.error)
    const pkg: ProjectPackage = {
      ...checked.value,
      comments: [],
      library: checked.value.library.flatMap((item): PackageLibraryItem[] => {
        if (item.whiteboard) return [{ ...item, whiteboard: templateWhiteboard(item.whiteboard) }]
        return PACKAGE_TEXT_KINDS.includes(item.kind) ? [item] : []
      }),
      template: checked.value.template ?? { description: 'Imported from a file.', icon: 'file' }
    }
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
      throw new Error(t('errors:projectPackageService.templateNotFound'))
    const checked = validateProjectPackage(json)
    if (!checked.ok) throw new Error(checked.error)
    if (fs.existsSync(this.savedPath(templateId)))
      throw new Error(t('errors:projectPackageService.templateAlreadyExists'))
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
    if (!checked.ok)
      throw new Error(t('errors:projectPackageService.templateCantUsed', { error: checked.error }))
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
  if (typeof value !== 'string' || !value.trim())
    throw new Error(t('errors:projectPackageService.giveTemplateName'))
  if (value.trim().length > MAX_TEMPLATE_NAME)
    throw new Error(t('errors:projectPackageService.templateNameCanMost', { MAX_TEMPLATE_NAME }))
  return value.trim()
}

function templateDescription(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Saved from a project.'
  if (typeof value !== 'string') throw new Error('The description must be text')
  if (value.trim().length > MAX_TEMPLATE_DESCRIPTION)
    throw new Error(
      t('errors:projectPackageService.descriptionCanMostCharacters', { MAX_TEMPLATE_DESCRIPTION })
    )
  return value.trim() || 'Saved from a project.'
}

/** A Library file's name in an export's `library/`, unique within it. */
function uniqueFileName(fileName: string, used: Set<string>): string {
  const clean =
    [...fileName]
      .map((char) => (/[\\/:*?"<>|]/.test(char) || char.charCodeAt(0) < 32 ? '_' : char))
      .join('')
      .slice(0, 150) || 'file'
  const dot = clean.lastIndexOf('.')
  const stem = dot > 0 ? clean.slice(0, dot) : clean
  const extension = dot > 0 ? clean.slice(dot) : ''
  let name = clean
  for (let index = 2; used.has(name.toLowerCase()); index++) name = `${stem} (${index})${extension}`
  used.add(name.toLowerCase())
  return name
}

/**
 * Refuses to write a package that import, or the template list, would refuse
 * (too many tasks or too much text, for instance): the same check, before the
 * file is made.
 */
function refuseUnimportable(pkg: ProjectPackage): void {
  const checked = validateProjectPackage(pkg)
  if (!checked.ok) throw new Error(checked.error)
}

/** A template body with its checklist items' people put back from their refs (N2.2). */
function withChecklistPeople(
  body: TaskTemplateBody,
  refs: Record<string, string> | undefined,
  personIds: Map<string, string>
): Pick<TaskTemplateBody, 'checklistDetails'> {
  const byText = new Map((body.checklistDetails ?? []).map((detail) => [detail.text, detail]))
  for (const [text, ref] of Object.entries(refs ?? {})) {
    const assigneeId = personIds.get(ref) ?? null
    if (!assigneeId) continue
    byText.set(text, { text, dueDate: byText.get(text)?.dueDate ?? null, assigneeId })
  }
  const checklistDetails = body.checklist.flatMap((text) => {
    const detail = byText.get(text)
    return detail ? [detail] : []
  })
  return checklistDetails.length > 0 ? { checklistDetails } : {}
}
