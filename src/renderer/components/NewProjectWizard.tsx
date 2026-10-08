import { useEffect, useRef, useState } from 'react'
import type {
  NewProjectDefaults,
  NewProjectFolder,
  NewProjectGitignoreTemplate,
  NewProjectLocationCheck,
  NewProjectResult,
  ProjectTemplateSummary,
  RendererProject
} from '@shared/nexus-api'
import { BLANK_TEMPLATE_ID, SAMPLE_TEMPLATE_ID } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import {
  Button,
  Checkbox,
  Dialog,
  InlineAlert,
  Radio,
  RadioGroup,
  Select,
  TextArea,
  TextField
} from '../ui'
import { projectFolder } from '@shared/project-folder'
import './NewProjectWizard.css'
import { ProjectColorPicker } from './ProjectColorPicker'
import { TemplatePicker } from './TemplatePicker'
import { WizardSteps } from './WizardSteps'
import { ImportFlow } from './import/useImportDialog'

/**
 * Creating a project (D4). It starts with how to start: blank, from a
 * template (P5.8), the sample project, or an import (P6.1), which hands over
 * to the import dialog. Then where
 * the project lives: only in Nexus (the default, for most projects), in a
 * folder already on this PC, or in a new folder Nexus creates. Name and
 * colour come next, then create. A new folder adds today's setup step
 * (README, .gitignore, `git init`) and a review of exactly what will be
 * written before anything touches the disk.
 */
type Start = 'blank' | 'template' | 'sample' | 'import'
type Place = 'nexus' | 'existing' | 'new'
type Step = 'start' | 'template' | 'place' | 'details' | 'setup' | 'review' | 'done'

const GITIGNORE_OPTIONS: { value: NewProjectGitignoreTemplate; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'general', label: 'General (OS files, logs, .env)' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' }
]

function stepsFor(start: Start, place: Place): Exclude<Step, 'done'>[] {
  if (start === 'import') return ['start']
  const first: Exclude<Step, 'done'>[] = start === 'template' ? ['start', 'template'] : ['start']
  return [
    ...first,
    ...(place === 'new'
      ? (['place', 'details', 'setup', 'review'] as const)
      : (['place', 'details'] as const))
  ]
}

/** A readable default folder name: "My New App" -> "my-new-app". */
function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** The last segment of a Windows or POSIX path. */
function baseName(folderPath: string): string {
  return (
    folderPath
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? ''
  )
}

export function NewProjectWizard({
  onClose,
  onCreated,
  onOpen
}: {
  onClose: () => void
  /** Called once the project is registered, while the success step is showing. */
  onCreated: (project: RendererProject) => void | Promise<void>
  /** The success step's primary action. */
  onOpen: (project: RendererProject) => void
}) {
  const [step, setStep] = useState<Step>('start')
  const [start, setStart] = useState<Start>('blank')
  const [templates, setTemplates] = useState<ProjectTemplateSummary[]>([])
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [place, setPlace] = useState<Place>('nexus')
  const [defaults, setDefaults] = useState<NewProjectDefaults | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [existingPath, setExistingPath] = useState('')
  const [parentPath, setParentPath] = useState('')
  const [folderName, setFolderName] = useState('')
  const [check, setCheck] = useState<NewProjectLocationCheck | null>(null)

  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [color, setColor] = useState('')

  const [initGit, setInitGit] = useState(true)
  const [initialCommit, setInitialCommit] = useState(true)
  const [addReadme, setAddReadme] = useState(true)
  const [gitignore, setGitignore] = useState<NewProjectGitignoreTemplate>('general')

  const [result, setResult] = useState<NewProjectResult | null>(null)
  const checkSeq = useRef(0)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    void (async () => {
      const res = await window.nexusAPI.getNewProjectDefaults()
      if (!res.ok) {
        setError(res.error)
        return
      }
      setDefaults(res.value)
      setParentPath((current) => current || res.value.parentPath)
      setColor((current) => current || res.value.colors[0] || '')
      const list = await window.nexusAPI.listProjectTemplates()
      if (list.ok) {
        // Blank and the sample project are choices of their own.
        const choices = list.value.filter(
          (template) => template.id !== BLANK_TEMPLATE_ID && template.id !== SAMPLE_TEMPLATE_ID
        )
        setTemplates(choices)
        setTemplateId((current) => current ?? choices[0]?.id ?? null)
      }
      if (!res.value.gitAvailable) {
        setInitGit(false)
        setInitialCommit(false)
      } else if (!res.value.gitIdentityConfigured) {
        // Offered, not assumed: the commit would fail and leave a repository
        // agents cannot start from, so the human opts in knowingly.
        setInitialCommit(false)
      }
    })()
  }, [])

  // The name defaults to the template's or the folder's, until the human types their own.
  const folderLabel =
    place === 'existing' ? baseName(existingPath) : place === 'new' ? folderName : ''
  const chosenTemplate =
    start === 'template' ? (templates.find((template) => template.id === templateId) ?? null) : null
  const startLabel =
    start === 'sample'
      ? BRAND.sampleProjectName
      : start === 'template'
        ? (chosenTemplate?.name ?? '')
        : ''
  const suggestedName = startLabel || folderLabel
  useEffect(() => {
    if (!nameTouched) setName(suggestedName)
  }, [suggestedName, nameTouched])

  // Validate a new folder's path as it is typed, so "already exists" is
  // discovered on the first step and not after pressing Create.
  useEffect(() => {
    if (place !== 'new') return
    const seq = ++checkSeq.current
    const timer = setTimeout(() => {
      void (async () => {
        const res = await window.nexusAPI.checkNewProjectLocation(parentPath, folderName)
        if (seq !== checkSeq.current) return
        setCheck(res.ok ? res.value : { projectPath: '', problem: res.error })
      })()
    }, 150)
    return () => clearTimeout(timer)
  }, [place, parentPath, folderName])

  const browse = async (title: string, apply: (folder: string) => void) => {
    setError(null)
    const res = await window.nexusAPI.browseForFolder(title)
    if (!res.ok) setError(res.error)
    else if (res.value) apply(res.value)
  }

  const tags = tagsText
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)

  const steps = stepsFor(start, place)
  const stepIndex = steps.indexOf(step as Exclude<Step, 'done'>)
  const isLastStep = stepIndex === steps.length - 1
  const trimmedName = name.trim()
  const locationProblem =
    place === 'new' && folderName.trim() && check?.problem ? check.problem : null
  const placeReady =
    place === 'nexus' ||
    (place === 'existing' && existingPath.trim().length > 0) ||
    (place === 'new' && folderName.trim().length > 0 && check !== null && check.problem === null)
  const stepReady =
    step === 'place'
      ? placeReady
      : step === 'details'
        ? trimmedName.length > 0
        : step === 'template'
          ? chosenTemplate !== null
          : true
  const gitAvailable = defaults?.gitAvailable ?? true
  const identityMissing = gitAvailable && defaults?.gitIdentityConfigured === false

  const folderRequest = (): NewProjectFolder => {
    if (place === 'existing') return { kind: 'existing', path: existingPath.trim() }
    if (place === 'new') {
      return {
        kind: 'new',
        parentPath,
        folderName: folderName.trim(),
        initGit,
        addReadme,
        gitignore,
        initialCommit: initGit && initialCommit
      }
    }
    return null
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await window.nexusAPI.createProject({
        name: trimmedName,
        color,
        tags,
        notes: description,
        folder: folderRequest(),
        ...(start === 'sample'
          ? { templateId: SAMPLE_TEMPLATE_ID }
          : start === 'template' && templateId
            ? { templateId }
            : {})
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setResult(res.value)
      setStep('done')
      await onCreated(res.value.project)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    setError(null)
    // Import has its own guided steps: the wizard hands over to it.
    if (step === 'start' && start === 'import') setImporting(true)
    else if (isLastStep) void create()
    else setStep(steps[stepIndex + 1])
  }

  const finished = step === 'done'
  const createdFolder = result ? projectFolder(result.project) : null
  if (importing)
    return (
      <ImportFlow
        target={{ kind: 'new' }}
        onClose={() => setImporting(false)}
        onImported={onClose}
      />
    )

  const footer = finished ? (
    <>
      <Button onClick={onClose}>Close</Button>
      {result && (
        <Button variant="primary" onClick={() => onOpen(result.project)}>
          Open project
        </Button>
      )}
    </>
  ) : (
    <>
      <Button onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      {stepIndex > 0 && (
        <Button disabled={busy} onClick={() => setStep(steps[stepIndex - 1])}>
          Back
        </Button>
      )}
      <Button variant="primary" loading={busy} disabled={busy || !stepReady} onClick={next}>
        {isLastStep && start !== 'import' ? 'Create project' : 'Next'}
      </Button>
    </>
  )

  return (
    <Dialog
      open
      onClose={onClose}
      canDismiss={!busy}
      closeOnBackdrop={false}
      title={finished ? (result?.project.name ?? 'Project created') : 'New project'}
      description={
        finished ? undefined : `Step ${stepIndex + 1} of ${steps.length}: ${STEP_LABELS[step]}`
      }
      footer={footer}
      className="nexus-newproject-wizard"
    >
      <div className="nexus-newproject-body">
        {!finished && (
          <WizardSteps steps={steps.map((id) => STEP_LABELS[id])} current={stepIndex} />
        )}
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'start' && (
          <RadioGroup legend="How do you want to start?">
            <Radio
              name="new-project-start"
              label="Blank"
              hint="An empty project to fill in yourself."
              checked={start === 'blank'}
              onChange={() => setStart('blank')}
              data-autofocus
            />
            <Radio
              name="new-project-start"
              label="From a template"
              hint="A ready-made plan, such as a product launch, an event or a study plan, with its milestones and tasks."
              checked={start === 'template'}
              disabled={templates.length === 0}
              onChange={() => setStart('template')}
            />
            <Radio
              name="new-project-start"
              label="Sample project"
              hint={`“${BRAND.sampleProjectName}”: a short tour whose tasks teach you ${BRAND.name} by doing. Remove it when you are done.`}
              checked={start === 'sample'}
              onChange={() => setStart('sample')}
            />
            <Radio
              name="new-project-start"
              label="Import into a new project"
              hint={`From a spreadsheet (CSV), a Trello board, or a ${BRAND.name} project file.`}
              checked={start === 'import'}
              onChange={() => setStart('import')}
            />
          </RadioGroup>
        )}

        {step === 'template' && (
          <TemplatePicker templates={templates} value={templateId} onChange={setTemplateId} />
        )}

        {step === 'place' && (
          <>
            <RadioGroup legend="Where does this project live?">
              <Radio
                name="new-project-place"
                label="Just in Nexus"
                hint="For most projects: plans, tasks and documents, with nothing on disk to manage. You can link a folder later."
                checked={place === 'nexus'}
                onChange={() => setPlace('nexus')}
              />
              <Radio
                name="new-project-place"
                label="A folder on this PC"
                hint="Pick a folder that already exists. Nexus reads it and never writes into it."
                checked={place === 'existing'}
                onChange={() => setPlace('existing')}
              />
              <Radio
                name="new-project-place"
                label="A new folder"
                hint="Nexus creates the folder, with a README, a .gitignore and a Git repository if you want them."
                checked={place === 'new'}
                onChange={() => setPlace('new')}
              />
            </RadioGroup>

            {place === 'existing' && (
              <div className="nexus-newproject-row">
                <TextField
                  label="Folder"
                  value={existingPath}
                  onChange={(event) => setExistingPath(event.target.value)}
                  spellCheck={false}
                  placeholder="C:\Users\you\Documents\project"
                />
                <Button onClick={() => void browse('Choose the project folder', setExistingPath)}>
                  Browse…
                </Button>
              </div>
            )}

            {place === 'new' && (
              <>
                <div className="nexus-newproject-row">
                  <TextField
                    label="Create it in"
                    value={parentPath}
                    onChange={(event) => setParentPath(event.target.value)}
                    spellCheck={false}
                  />
                  <Button
                    onClick={() => void browse('Choose where to create the project', setParentPath)}
                  >
                    Browse…
                  </Button>
                </div>
                <TextField
                  label="Folder name"
                  value={folderName}
                  onChange={(event) => setFolderName(event.target.value)}
                  spellCheck={false}
                  placeholder={slugify('My new project')}
                  error={locationProblem ?? undefined}
                  hint={
                    check?.projectPath && !locationProblem && folderName.trim()
                      ? `Will be created at ${check.projectPath}`
                      : undefined
                  }
                />
              </>
            )}
          </>
        )}

        {step === 'details' && (
          <>
            <TextField
              label="Project name"
              value={name}
              onChange={(event) => {
                setNameTouched(true)
                setName(event.target.value)
              }}
              placeholder="Website relaunch"
              maxLength={80}
              data-autofocus
            />
            <ProjectColorPicker
              colors={defaults?.colors ?? []}
              value={color}
              onChange={setColor}
              name="new-project-color"
            />
            <TextArea
              label="Description"
              hint={
                place === 'new'
                  ? 'Optional. Saved as the project notes and written into the README.'
                  : 'Optional. Saved as the project notes.'
              }
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
            />
            <TextField
              label="Tags"
              hint="Optional, separated by commas."
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
            />
          </>
        )}

        {step === 'setup' && (
          <>
            <Checkbox
              label="Initialize a Git repository"
              hint={
                gitAvailable
                  ? 'Agents work in their own copies of your repository, so they need one.'
                  : 'Git was not found on this PC. Install it, then initialize the folder later.'
              }
              checked={initGit}
              disabled={!gitAvailable}
              onChange={(event) => setInitGit(event.target.checked)}
            />
            <Checkbox
              label="Make an initial commit"
              hint="Agents start from your latest commit, so they can't start until one exists."
              checked={initGit && initialCommit}
              disabled={!initGit}
              onChange={(event) => setInitialCommit(event.target.checked)}
            />
            {initGit && identityMissing && (
              <InlineAlert tone="warning">
                Git has no user.name or user.email set, so the initial commit will likely fail. Set
                them with git config --global first, or commit later yourself.
              </InlineAlert>
            )}
            <Checkbox
              label="Add a README.md"
              checked={addReadme}
              onChange={(event) => setAddReadme(event.target.checked)}
            />
            <Select
              label=".gitignore"
              value={gitignore}
              options={GITIGNORE_OPTIONS}
              onChange={(event) => setGitignore(event.target.value as NewProjectGitignoreTemplate)}
            />
          </>
        )}

        {step === 'review' && (
          <>
            <p>Nexus will create this folder and add the project:</p>
            <table className="nexus-newproject-table">
              <tbody>
                <tr>
                  <th>Name</th>
                  <td>
                    <span className="nexus-newproject-swatch" style={{ backgroundColor: color }} />
                    {trimmedName}
                  </td>
                </tr>
                <tr>
                  <th>Folder</th>
                  <td>
                    <code>{check?.projectPath}</code>
                  </td>
                </tr>
                {tags.length > 0 && (
                  <tr>
                    <th>Tags</th>
                    <td>{tags.join(', ')}</td>
                  </tr>
                )}
                <tr>
                  <th>Git</th>
                  <td>
                    {!initGit
                      ? "Not a Git repository. Agents can't work here until you run git init."
                      : initialCommit
                        ? 'New repository with an initial commit'
                        : 'New repository, no commits yet'}
                  </td>
                </tr>
                <tr>
                  <th>Files</th>
                  <td>
                    {[addReadme && 'README.md', gitignore !== 'none' && '.gitignore']
                      .filter(Boolean)
                      .join(', ') || 'None: an empty folder'}
                  </td>
                </tr>
              </tbody>
            </table>
            {initGit && !initialCommit && (
              <InlineAlert tone="warning">
                With no commit, agents can't start in this project until you make one.
              </InlineAlert>
            )}
          </>
        )}

        {step === 'done' && result && (
          <>
            {createdFolder === null ? (
              <p>
                The project lives in Nexus. To use files, Git or agents with it later, link a folder
                in Settings › Projects.
              </p>
            ) : (
              <p>
                Added the project with its folder <code>{createdFolder}</code>.
              </p>
            )}
            {(result.gitInitialized || result.committed || result.createdFiles.length > 0) && (
              <ul className="nexus-newproject-list">
                {result.gitInitialized && <li>Git repository initialized</li>}
                {result.committed && <li>Initial commit made</li>}
                {result.createdFiles.map((file) => (
                  <li key={file}>
                    Wrote <code>{file}</code>
                  </li>
                ))}
              </ul>
            )}
            {result.warnings.map((warning) => (
              <InlineAlert key={warning} tone="warning">
                {warning}
              </InlineAlert>
            ))}
          </>
        )}
      </div>
    </Dialog>
  )
}

const STEP_LABELS: Record<Step, string> = {
  start: 'How to start',
  template: 'Template',
  place: 'Where it lives',
  details: 'Name and colour',
  setup: 'Folder setup',
  review: 'Review',
  done: 'Done'
}
