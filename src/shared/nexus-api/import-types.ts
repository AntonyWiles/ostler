import type { PlanningPriority, PlanningWorkItemStatus } from './planning-types'
import type { PlanningFieldType } from './field-types'
import type { SavedViewConfig } from './search-types'

// ─── Import and export (P6.1) ───────────────────────────────────────────────

/** Where an import came from; `import_batches.source`. */
export type ImportSource = 'csv' | 'trello' | 'package' | 'github'

/** A file the person picked, read by main and kept there until it is imported. */
export interface ImportFileInfo {
  /** Main's handle on the bytes it read; valid for this session only. */
  fileId: string
  fileName: string
  kind: ImportSource
  sizeBytes: number
  /** For a project package: what it holds. */
  packageSummary?: ImportPackageSummary
}

export interface ImportPackageSummary {
  name: string
  milestoneCount: number
  taskCount: number
  /** Library files beside the package (a full export's `library/` folder). */
  fileCount: number
  isTemplate: boolean
}

// ─── CSV ───────────────────────────────────────────────────────────────────

export type CsvEncoding = 'utf-8' | 'windows-1252'
export type CsvDelimiter = ',' | ';' | '\t'
export type CsvDateFormat = 'iso' | 'dmy' | 'mdy'

/** The task fields a CSV column can map to. */
export type CsvField =
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'labels'
  | 'start'
  | 'due'
  | 'estimate'
  | 'milestone'
  /** An iteration of the project, by name (R6.1); one that is not there is left out. */
  | 'iteration'
  /** Hidden until this date (N1.1a). */
  | 'showFrom'
  /** In Someday (N1.1a): a filled cell other than "no", "false" or "0". */
  | 'someday'
  | 'checklist'
  /** The other tool's id for the row, which parents and dependencies name (R4.2). */
  | 'key'
  /** The parent task: a key or a title in the same file; the row becomes its subtask. */
  | 'parent'
  /** Tasks this one waits on, by key or title (Waits on). */
  | 'waitsOn'
  /** Tasks that wait on this one, by key or title. */
  | 'blocks'
  /** A filled cell (a completion date, say) makes the task Done. */
  | 'done'

/** Column mapping: each field to a header's index, or null for none. */
export type CsvColumnMap = Record<CsvField, number | null>

/** The other tools whose CSV exports Nexus recognises (R4.2). */
export type CsvPresetId = 'asana' | 'jira' | 'linear' | 'planner' | 'todoist'

/** What the person chose; anything left out is detected or guessed. */
export interface CsvImportOptions {
  /**
   * The other tool the file came from (R4.2), or 'none' to map every column
   * by hand. Detected from the header when left out.
   */
  preset?: CsvPresetId | 'none'
  encoding?: CsvEncoding
  delimiter?: CsvDelimiter
  columns?: Partial<CsvColumnMap>
  /** Each distinct status value (as written in the file) to a Nexus status. */
  statusMap?: Record<string, PlanningWorkItemStatus>
  priorityMap?: Record<string, PlanningPriority>
  dateFormat?: CsvDateFormat
  /**
   * Custom fields (R2.2): a column (by index, as a string key) to an existing
   * field, a new field, or null to leave it out. A column left out here goes
   * to the field with its header's name, when the project has one.
   */
  fieldColumns?: Record<string, CsvFieldTarget | null>
}

/** Where a CSV column's values go among custom fields (R2.2). */
export type CsvFieldTarget =
  { fieldId: string } | { create: { name: string; type: PlanningFieldType } }

/** A column no task field uses, and the custom field it fills, if any. */
export interface CsvCustomColumn {
  column: number
  header: string
  target: CsvFieldTarget | null
  /** The type a new field from this column would get, from its values. */
  suggestedType: PlanningFieldType
}

/** A distinct value in the status or priority column, how often, and where it maps. */
export interface CsvValueMapping<T extends string> {
  value: string
  count: number
  mapped: T
}

export interface ImportRowIssue {
  /** The field the problem is in, or null for the row. */
  field: CsvField | null
  message: string
}

/** One row of the preview: the task it would make, and its problems. */
export interface ImportPreviewRow {
  /** 1-based line of the file (the header is line 1), or the card's place on a board. */
  line: number
  title: string
  cells: Partial<Record<CsvField, string>>
  errors: ImportRowIssue[]
  warnings: ImportRowIssue[]
}

/** The dry run: everything about the import, before anything is written. */
export interface ImportPreviewTotals {
  rowCount: number
  /** Rows that will become tasks (rows with an error are skipped). */
  importableCount: number
  errorRowCount: number
  warningRowCount: number
  errorCount: number
  warningCount: number
  /** Milestones and people that will be created because they are not there yet. */
  newMilestones: string[]
  newPeople: string[]
}

export interface CsvImportPreview extends ImportPreviewTotals {
  /** The preset in use (R4.2), or null for the plain mapping. */
  preset: CsvPresetId | null
  /** The preset the header matches, whatever was chosen. */
  detectedPreset: CsvPresetId | null
  /** Tasks the import makes subtasks, and Waits on links it makes. */
  subtaskCount: number
  dependencyCount: number
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  dateFormat: CsvDateFormat
  headers: string[]
  columns: CsvColumnMap
  statuses: CsvValueMapping<PlanningWorkItemStatus>[]
  priorities: CsvValueMapping<PlanningPriority>[]
  /** The columns no task field uses, for custom fields (R2.2). */
  customColumns: CsvCustomColumn[]
  /** Fields the import will create. */
  newFields: string[]
  /** The project's custom fields, for mapping a column to one. */
  existingFields: { id: string; name: string }[]
  /** How many iterations the project has (R6.1): with none, the Iteration column is not offered. */
  iterationCount?: number
  /** The first 50 rows. */
  rows: ImportPreviewRow[]
}

// ─── Trello ────────────────────────────────────────────────────────────────

export interface TrelloImportOptions {
  /** Each list's id to a Nexus status. */
  listMap?: Record<string, PlanningWorkItemStatus>
  /** Archived cards, and the cards of archived lists, come too. */
  includeArchived?: boolean
}

export interface TrelloListMapping {
  id: string
  name: string
  cardCount: number
  archived: boolean
  mapped: PlanningWorkItemStatus
}

export interface TrelloImportPreview extends ImportPreviewTotals {
  boardName: string
  lists: TrelloListMapping[]
  archivedCardCount: number
  labelCount: number
  memberCount: number
  rows: ImportPreviewRow[]
}

// ─── Running and undoing ───────────────────────────────────────────────────

/** Into an existing project, or a new one named here. */
export type ImportTarget = { kind: 'project'; projectId: string } | { kind: 'new'; name?: string }

export type ImportRequest =
  | { kind: 'csv'; options: CsvImportOptions }
  | { kind: 'trello'; options: TrelloImportOptions }
  | { kind: 'package' }
  /** Issues read with `loadGithubIssues` (R4.4): into an existing project. */
  | { kind: 'github' }

/** An `import_batches` row: one import, undoable in one step. */
export interface ImportBatch {
  id: string
  projectId: string
  source: ImportSource
  fileName: string
  createdAt: number
  itemCount: number
  undoneAt: number | null
}

export interface ImportResult {
  batch: ImportBatch
  projectId: string
  projectName: string
  /** Rows skipped because of errors, and Library files that could not come across. */
  skipped: number
  warnings: string[]
}

export interface ImportUndoCheck {
  batch: ImportBatch
  /** Tasks of the batch still on the project (not in the recycle bin). */
  taskCount: number
  /** Tasks changed since the import: kept unless the person says otherwise. */
  changed: { id: string; title: string }[]
}

export interface ImportUndoResult {
  batch: ImportBatch
  /** Moved to the recycle bin: what "Undo" puts back. */
  movedIds: string[]
  /** Changed since the import, and kept. */
  kept: { id: string; title: string }[]
}

// ─── Export and print ──────────────────────────────────────────────────────

/** The CSV export's columns, the List view's (`LIST_COLUMN_IDS`). */
export interface TaskCsvExportRequest {
  /** In this order; all live tasks when left out. */
  taskIds?: string[]
  /** In this order; every column when left out. */
  columns?: string[]
  /** "Website relaunch - List" */
  fileName?: string
}

export interface ProjectExportOptions {
  /** Comments travel too (default true). */
  comments?: boolean
}

/** "Export to calendar file…" and `GET /export?format=ics` (R4.1, D37). */
export interface CalendarExportOptions {
  /** Finished tasks and milestones too (default false). */
  includeFinished?: boolean
}

/** "Share as a web page…" and `GET /export?format=html` (R4.1, D37). */
export interface ShareReportOptions {
  /** Task descriptions (default false). */
  descriptions?: boolean
  /** The decisions log (default false). */
  decisions?: boolean
  /** Finished tasks (default true). */
  finished?: boolean
  /** People's names (default true). */
  people?: boolean
  /** How the task list is grouped (default status). */
  groupBy?: 'status' | 'milestone'
}

export type PrintableView = 'list' | 'overview' | 'timeline'

export interface PrintRequest {
  view: PrintableView
  /** The view's filter, search, sort and columns as it shows them now. */
  config?: SavedViewConfig
  /** Save as PDF to a file the person picks, or send to a printer. */
  output: 'pdf' | 'printer'
}

/** Print my week (N3.1b): Home's Today and Upcoming on one sheet. */
export interface MyWeekPrintRequest {
  /** The renderer's local date, `YYYY-MM-DD`, as Home asks with. */
  today: string
  output: 'pdf' | 'printer'
}
