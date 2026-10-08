import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CsvDateFormat,
  CsvDelimiter,
  CsvEncoding,
  CsvField,
  CsvImportOptions,
  CsvImportPreview,
  ImportFileInfo,
  ImportPreviewRow,
  ImportRequest,
  ImportResult,
  ImportTarget,
  PlanningPriority,
  PlanningWorkItemStatus,
  TrelloImportOptions,
  TrelloImportPreview
} from '@shared/nexus-api'
import { CSV_FIELDS, CSV_FIELD_LABELS } from '@shared/import/csv-import'
import { plural } from '@shared/plural'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPriorityLabel,
  taskStatusLabel
} from '@shared/task-labels'
import { BRAND } from '@shared/brand'
import { useNexus } from '../../context/NexusContext'
import {
  Button,
  Checkbox,
  DataTable,
  Dialog,
  InlineAlert,
  Select,
  Spinner,
  TextField,
  VisuallyHidden,
  type DataTableColumn,
  type DataTableEntry
} from '../../ui'
import { FileInput, FolderOutput, Icon, TriangleAlert, CircleAlert } from '../../ui/icons'
import { WizardSteps } from '../WizardSteps'
import './ImportDialog.css'

/** Where the import goes: a given project, a new project, or the person chooses. */
export type ImportDialogTarget = ImportTarget | { kind: 'choose' }

type Step = 'file' | 'map' | 'preview' | 'package'

const NEW_PROJECT = '__new__'

const ENCODINGS: { value: CsvEncoding; label: string }[] = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'windows-1252', label: 'Windows (Excel’s default)' }
]
const DELIMITERS: { value: CsvDelimiter; label: string }[] = [
  { value: ',', label: 'Comma' },
  { value: ';', label: 'Semicolon' },
  { value: '\t', label: 'Tab' }
]
const DATE_FORMATS: { value: CsvDateFormat; label: string }[] = [
  { value: 'iso', label: 'Year-month-day (2026-10-20)' },
  { value: 'dmy', label: 'Day/month/year (20/10/2026)' },
  { value: 'mdy', label: 'Month/day/year (10/20/2026)' }
]
const STATUS_OPTIONS = TASK_STATUSES.map((status) => ({
  value: status,
  label: taskStatusLabel(status)
}))
const PRIORITY_OPTIONS = [...TASK_PRIORITIES].reverse().map((priority) => ({
  value: priority,
  label: taskPriorityLabel(priority)
}))
/** Value mappings shown; a column with more distinct values maps the rest by guess. */
const MAX_VALUE_ROWS = 40

const STEP_LABELS: Record<Step, string> = {
  file: 'File',
  map: 'Mapping',
  preview: 'Preview',
  package: 'Project'
}

/**
 * Import (P6.1), a guided dialog: pick a file (main reads it), map its
 * columns and values, check a preview of the first 50 rows with every
 * row's problems counted, then import in one step that can be undone.
 * CSV and Trello land in a project or a new one; a Nexus project file or
 * export folder always becomes a new project.
 */
export function ImportDialog({
  target,
  onClose,
  onImported
}: {
  target: ImportDialogTarget
  onClose: () => void
  onImported: (result: ImportResult) => void
}) {
  const { projects } = useNexus()
  const [file, setFile] = useState<ImportFileInfo | null>(null)
  const [step, setStep] = useState<Step>('file')
  const [destination, setDestination] = useState(
    target.kind === 'project' ? target.projectId : NEW_PROJECT
  )
  const [csvOptions, setCsvOptions] = useState<CsvImportOptions>({})
  const [trelloOptions, setTrelloOptions] = useState<TrelloImportOptions>({})
  const [csvPreview, setCsvPreview] = useState<CsvImportPreview | null>(null)
  const [trelloPreview, setTrelloPreview] = useState<TrelloImportPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [projectName, setProjectName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const imported = useRef(false)
  const fileId = file?.fileId ?? null

  // Main holds the file until the import runs; closing lets it go.
  useEffect(
    () => () => {
      if (fileId && !imported.current) void window.nexusAPI.forgetImportFile(fileId)
    },
    [fileId]
  )

  const isPackage = file?.kind === 'package'
  const intoNew = isPackage || destination === NEW_PROJECT
  const projectId = intoNew ? null : destination
  const targetProject = projects.find((project) => project.id === projectId) ?? null

  // The dry run, again whenever the mapping changes.
  useEffect(() => {
    if (!fileId || isPackage) return
    let cancelled = false
    setPreviewing(true)
    const timer = setTimeout(() => {
      void (async () => {
        const result =
          file?.kind === 'csv'
            ? await window.nexusAPI.previewCsvImport(fileId, csvOptions, projectId)
            : await window.nexusAPI.previewTrelloImport(fileId, trelloOptions, projectId)
        if (cancelled) return
        setPreviewing(false)
        if (!result.ok) {
          setError(result.error)
          return
        }
        setError(null)
        if (file?.kind === 'csv') setCsvPreview(result.value as CsvImportPreview)
        else setTrelloPreview(result.value as TrelloImportPreview)
      })()
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [fileId, file?.kind, isPackage, csvOptions, trelloOptions, projectId])

  const choose = async (mode: 'file' | 'folder') => {
    setError(null)
    const result = await window.nexusAPI.pickImportFile(mode)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.value) return
    if (fileId) void window.nexusAPI.forgetImportFile(fileId)
    setFile(result.value)
    setCsvOptions({})
    setTrelloOptions({})
    setCsvPreview(null)
    setTrelloPreview(null)
    setProjectName(
      result.value.packageSummary?.name ?? result.value.fileName.replace(/\.[^.]+$/, '')
    )
  }

  const preview: CsvImportPreview | TrelloImportPreview | null =
    file?.kind === 'csv' ? csvPreview : file?.kind === 'trello' ? trelloPreview : null
  useEffect(() => {
    if (file?.kind === 'trello' && trelloPreview) setProjectName(trelloPreview.boardName)
  }, [file?.kind, trelloPreview?.boardName])

  const steps: Step[] = isPackage ? ['file', 'package'] : ['file', 'map', 'preview']
  const stepIndex = steps.indexOf(step)
  const isLast = stepIndex === steps.length - 1
  const ready =
    step === 'file'
      ? file !== null
      : step === 'map'
        ? preview !== null
        : step === 'preview'
          ? preview !== null && preview.importableCount > 0 && !previewing
          : true

  const run = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    const request: ImportRequest =
      file.kind === 'csv'
        ? { kind: 'csv', options: csvOptions }
        : file.kind === 'trello'
          ? { kind: 'trello', options: trelloOptions }
          : { kind: 'package' }
    const importTarget: ImportTarget = intoNew
      ? { kind: 'new', name: projectName.trim() || undefined }
      : { kind: 'project', projectId: destination }
    const result = await window.nexusAPI.runImport(file.fileId, request, importTarget)
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    imported.current = true
    onImported(result.value)
  }

  const next = () => {
    setError(null)
    if (isLast) void run()
    else setStep(steps[stepIndex + 1])
  }

  const footer = (
    <>
      <Button onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      {stepIndex > 0 && (
        <Button disabled={busy} onClick={() => setStep(steps[stepIndex - 1])}>
          Back
        </Button>
      )}
      <Button variant="primary" loading={busy} disabled={busy || !ready} onClick={next}>
        {isLast
          ? preview
            ? `Import ${plural(preview.importableCount, 'task')}`
            : 'Import project'
          : 'Next'}
      </Button>
    </>
  )

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      canDismiss={!busy}
      closeOnBackdrop={false}
      title={targetProject && !isPackage ? `Import tasks into ${targetProject.name}` : 'Import'}
      description={`Step ${stepIndex + 1} of ${steps.length}: ${STEP_LABELS[step]}`}
      footer={footer}
      className="import-dialog"
    >
      <div className="import-dialog__body">
        <WizardSteps steps={steps.map((id) => STEP_LABELS[id])} current={stepIndex} />
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'file' && (
          <FileStep
            file={file}
            target={target}
            destination={destination}
            onDestination={setDestination}
            onChoose={(mode) => void choose(mode)}
          />
        )}

        {step === 'map' && file?.kind === 'csv' && (
          <CsvMapping
            preview={csvPreview}
            options={csvOptions}
            onChange={(patch) => setCsvOptions((current) => ({ ...current, ...patch }))}
          />
        )}
        {step === 'map' && file?.kind === 'trello' && (
          <TrelloMapping
            preview={trelloPreview}
            options={trelloOptions}
            onChange={(patch) => setTrelloOptions((current) => ({ ...current, ...patch }))}
          />
        )}

        {step === 'preview' && (
          <>
            {intoNew && (
              <TextField
                label="Project name"
                value={projectName}
                maxLength={80}
                onChange={(event) => setProjectName(event.target.value)}
              />
            )}
            {preview ? (
              <PreviewStep preview={preview} kind={file?.kind ?? 'csv'} loading={previewing} />
            ) : (
              <Spinner label="Checking the file" />
            )}
          </>
        )}

        {step === 'package' && file?.packageSummary && (
          <>
            <p>
              {file.packageSummary.isTemplate ? 'A template: ' : ''}
              {`“${file.packageSummary.name}”, with ${plural(file.packageSummary.milestoneCount, 'milestone')}, ${plural(file.packageSummary.taskCount, 'task')} and ${plural(file.packageSummary.fileCount, 'Library file')}.`}{' '}
              It becomes a new project. Everything in the file was checked; nothing is written until
              you import.
            </p>
            <TextField
              label="Project name"
              value={projectName}
              maxLength={80}
              onChange={(event) => setProjectName(event.target.value)}
            />
          </>
        )}
      </div>
    </Dialog>
  )
}

function FileStep({
  file,
  target,
  destination,
  onDestination,
  onChoose
}: {
  file: ImportFileInfo | null
  target: ImportDialogTarget
  destination: string
  onDestination: (value: string) => void
  onChoose: (mode: 'file' | 'folder') => void
}) {
  const { projects } = useNexus()
  return (
    <>
      <p>
        Bring in a spreadsheet saved as CSV (from Excel, Google Sheets, Jira or Asana), a Trello
        board exported as JSON, or a {BRAND.name} project file or export folder. The file is read,
        never changed.
      </p>
      <div className="import-dialog__choose">
        <Button icon={FileInput} onClick={() => onChoose('file')} data-autofocus>
          Choose a file…
        </Button>
        <Button icon={FolderOutput} variant="ghost" onClick={() => onChoose('folder')}>
          Choose an export folder…
        </Button>
      </div>
      {file && (
        <p className="import-dialog__file" aria-live="polite">
          <strong>{file.fileName}</strong>
          {' · '}
          {file.kind === 'csv'
            ? 'A spreadsheet (CSV)'
            : file.kind === 'trello'
              ? 'A Trello board'
              : `A ${BRAND.name} project`}
        </p>
      )}
      {file?.kind === 'package' && target.kind === 'project' && (
        <InlineAlert tone="info">
          A project file becomes a new project of its own, with its milestones, people and Library.
        </InlineAlert>
      )}
      {target.kind === 'choose' && file?.kind !== 'package' && (
        <Select
          label="Import into"
          value={destination}
          onChange={(event) => onDestination(event.target.value)}
          options={[
            { value: NEW_PROJECT, label: 'A new project' },
            ...projects
              .filter((project) => project.enabled)
              .map((project) => ({ value: project.id, label: project.name }))
          ]}
        />
      )}
    </>
  )
}

function CsvMapping({
  preview,
  options,
  onChange
}: {
  preview: CsvImportPreview | null
  options: CsvImportOptions
  onChange: (patch: Partial<CsvImportOptions>) => void
}) {
  if (!preview) return <Spinner label="Reading the file" />
  const columnOptions = [
    { value: '', label: 'Not imported' },
    ...preview.headers.map((header, index) => ({ value: String(index), label: header }))
  ]
  const setColumn = (field: CsvField, value: string) =>
    onChange({ columns: { ...preview.columns, [field]: value === '' ? null : Number(value) } })
  const setStatus = (value: string, status: PlanningWorkItemStatus) =>
    onChange({
      statusMap: {
        ...Object.fromEntries(preview.statuses.map((entry) => [entry.value, entry.mapped])),
        ...options.statusMap,
        [value]: status
      }
    })
  const setPriority = (value: string, priority: PlanningPriority) =>
    onChange({
      priorityMap: {
        ...Object.fromEntries(preview.priorities.map((entry) => [entry.value, entry.mapped])),
        ...options.priorityMap,
        [value]: priority
      }
    })
  return (
    <>
      <fieldset className="import-dialog__group">
        <legend>File</legend>
        <div className="import-dialog__grid">
          <Select
            label="Encoding"
            size="sm"
            value={preview.encoding}
            options={ENCODINGS}
            onChange={(event) => onChange({ encoding: event.target.value as CsvEncoding })}
          />
          <Select
            label="Separator"
            size="sm"
            value={preview.delimiter}
            options={DELIMITERS}
            onChange={(event) => onChange({ delimiter: event.target.value as CsvDelimiter })}
          />
          <Select
            label="Dates are written"
            size="sm"
            value={preview.dateFormat}
            options={DATE_FORMATS}
            onChange={(event) => onChange({ dateFormat: event.target.value as CsvDateFormat })}
          />
        </div>
      </fieldset>
      <fieldset className="import-dialog__group">
        <legend>Columns</legend>
        <p className="import-dialog__hint">
          Which column holds each part of a task. Labels split on commas or semicolons, checklists
          on new lines or semicolons; missing milestones are created.
        </p>
        <div className="import-dialog__grid">
          {CSV_FIELDS.map((field) => (
            <Select
              key={field}
              label={
                field === 'title'
                  ? `${CSV_FIELD_LABELS[field]} (required)`
                  : CSV_FIELD_LABELS[field]
              }
              size="sm"
              value={preview.columns[field] === null ? '' : String(preview.columns[field])}
              options={columnOptions}
              onChange={(event) => setColumn(field, event.target.value)}
            />
          ))}
        </div>
      </fieldset>
      {(preview.statuses.length > 0 || preview.priorities.length > 0) && (
        <fieldset className="import-dialog__group">
          <legend>Values</legend>
          <p className="import-dialog__hint">What each status and priority in the file becomes.</p>
          <div className="import-dialog__grid">
            {preview.statuses.slice(0, MAX_VALUE_ROWS).map((entry) => (
              <Select
                key={`status:${entry.value}`}
                label={`Status “${entry.value}” (${entry.count})`}
                size="sm"
                value={entry.mapped}
                options={STATUS_OPTIONS}
                onChange={(event) =>
                  setStatus(entry.value, event.target.value as PlanningWorkItemStatus)
                }
              />
            ))}
            {preview.priorities.slice(0, MAX_VALUE_ROWS).map((entry) => (
              <Select
                key={`priority:${entry.value}`}
                label={`Priority “${entry.value}” (${entry.count})`}
                size="sm"
                value={entry.mapped}
                options={PRIORITY_OPTIONS}
                onChange={(event) =>
                  setPriority(entry.value, event.target.value as PlanningPriority)
                }
              />
            ))}
          </div>
        </fieldset>
      )}
    </>
  )
}

function TrelloMapping({
  preview,
  options,
  onChange
}: {
  preview: TrelloImportPreview | null
  options: TrelloImportOptions
  onChange: (patch: Partial<TrelloImportOptions>) => void
}) {
  if (!preview) return <Spinner label="Reading the board" />
  return (
    <>
      <p>
        {`“${preview.boardName}”: ${plural(preview.lists.length, 'list')}, ${plural(preview.labelCount, 'label')} and ${plural(preview.memberCount, 'member')}. Members become people; labels keep their colours.`}
      </p>
      <fieldset className="import-dialog__group">
        <legend>Lists</legend>
        <p className="import-dialog__hint">
          The status each list’s cards get. Cards ticked as complete are Done.
        </p>
        <div className="import-dialog__grid">
          {preview.lists.map((list) => (
            <Select
              key={list.id}
              label={`${list.name} (${list.cardCount})${list.archived ? ' · archived' : ''}`}
              size="sm"
              value={list.mapped}
              options={STATUS_OPTIONS}
              onChange={(event) =>
                onChange({
                  listMap: {
                    ...Object.fromEntries(preview.lists.map((entry) => [entry.id, entry.mapped])),
                    ...options.listMap,
                    [list.id]: event.target.value as PlanningWorkItemStatus
                  }
                })
              }
            />
          ))}
        </div>
      </fieldset>
      <Checkbox
        label={`Include archived cards (${preview.archivedCardCount})`}
        checked={options.includeArchived === true}
        disabled={preview.archivedCardCount === 0}
        onChange={(event) => onChange({ includeArchived: event.target.checked })}
      />
    </>
  )
}

/** Problems as words: "1 error, 2 warnings". */
function problemCount(row: ImportPreviewRow): string {
  return [
    row.errors.length > 0 ? plural(row.errors.length, 'error') : '',
    row.warnings.length > 0 ? plural(row.warnings.length, 'warning') : ''
  ]
    .filter(Boolean)
    .join(', ')
}

function PreviewStep({
  preview,
  kind,
  loading
}: {
  preview: CsvImportPreview | TrelloImportPreview
  kind: ImportFileInfo['kind']
  loading: boolean
}) {
  const fields: CsvField[] = useMemo(() => {
    if ('columns' in preview)
      return CSV_FIELDS.filter((field) => field !== 'title' && preview.columns[field] !== null)
    return ['status', 'labels', 'assignee', 'due', 'checklist']
  }, [preview])

  const columns: DataTableColumn<ImportPreviewRow>[] = [
    {
      id: 'line',
      header: kind === 'csv' ? 'Row' : 'Card',
      width: 64,
      align: 'end',
      cell: (row) => <span className="tabular-nums">{row.line}</span>
    },
    {
      id: 'title',
      header: 'Title',
      width: 240,
      cell: (row) => <PreviewCell row={row} field="title" text={row.title} />
    },
    ...fields.map((field): DataTableColumn<ImportPreviewRow> => ({
      id: field,
      header: kind === 'trello' && field === 'status' ? 'List' : CSV_FIELD_LABELS[field],
      width: field === 'description' ? 220 : 130,
      cell: (row) => <PreviewCell row={row} field={field} text={row.cells[field] ?? ''} />
    })),
    {
      id: 'problems',
      header: 'Problems',
      width: 260,
      cell: (row) =>
        row.errors.length + row.warnings.length === 0 ? null : (
          <span
            className={
              row.errors.length > 0 ? 'import-dialog__problem is-error' : 'import-dialog__problem'
            }
            title={[...row.errors, ...row.warnings].map((issue) => issue.message).join('\n')}
          >
            {`${problemCount(row)}: ${[...row.errors, ...row.warnings][0].message}`}
          </span>
        )
    }
  ]
  const entries: DataTableEntry<ImportPreviewRow>[] = preview.rows.map((row) => ({
    kind: 'row',
    id: String(row.line),
    row,
    label: `${kind === 'csv' ? 'Row' : 'Card'} ${row.line}: ${row.title || 'no title'}${
      row.errors.length + row.warnings.length > 0 ? `, ${problemCount(row)}` : ''
    }`
  }))

  return (
    <>
      <div className="import-dialog__summary" aria-live="polite" aria-busy={loading}>
        <p>
          <strong>{plural(preview.importableCount, 'task')}</strong> will be imported
          {preview.errorRowCount > 0
            ? `; ${plural(preview.errorRowCount, kind === 'csv' ? 'row' : 'card')} with errors will be skipped`
            : ''}
          {preview.warningCount > 0
            ? `. ${plural(preview.warningCount, 'warning')} in ${plural(preview.warningRowCount, kind === 'csv' ? 'row' : 'card')}: those values are shortened or left empty`
            : ''}
          .
        </p>
        {(preview.newMilestones.length > 0 || preview.newPeople.length > 0) && (
          <p className="import-dialog__hint">
            {[
              preview.newMilestones.length > 0
                ? `New milestones: ${preview.newMilestones.join(', ')}.`
                : '',
              preview.newPeople.length > 0 ? `New people: ${preview.newPeople.join(', ')}.` : ''
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        <p className="import-dialog__hint">
          {preview.rowCount > preview.rows.length
            ? `The first ${preview.rows.length} of ${preview.rowCount} are shown. `
            : ''}
          Nothing is written until you import, and the import can be undone from the Inbox.
        </p>
      </div>
      <DataTable
        label="Import preview"
        className="import-dialog__table"
        columns={columns}
        entries={entries}
      />
    </>
  )
}

/** A preview cell, marked when that value has a problem. */
function PreviewCell({
  row,
  field,
  text
}: {
  row: ImportPreviewRow
  field: CsvField
  text: string
}) {
  const error = row.errors.find((issue) => issue.field === field)
  const warning = row.warnings.find((issue) => issue.field === field)
  const issue = error ?? warning
  if (!issue) return <span className="import-dialog__cell">{text}</span>
  return (
    <span
      className={`import-dialog__cell import-dialog__cell--${error ? 'error' : 'warning'}`}
      title={issue.message}
    >
      <Icon icon={error ? CircleAlert : TriangleAlert} />
      <span>{text || '(empty)'}</span>
      <VisuallyHidden>{`${error ? 'Error' : 'Warning'}: ${issue.message}`}</VisuallyHidden>
    </span>
  )
}
