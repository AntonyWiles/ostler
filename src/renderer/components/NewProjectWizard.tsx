import { useEffect, useRef, useState } from 'react'
import type {
  NewProjectDefaults,
  NewProjectFolder,
  NewProjectGitignoreTemplate,
  NewProjectLocationCheck,
  NewProjectResult,
  RendererProject
} from '@shared/nexus-api'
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

/**
 * Creating a project (D4). It starts with where the project lives: only in
 * Nexus (the default, for most projects), in a folder already on this PC, or
 * in a new folder Nexus creates. Name and colour come next, then create. A
 * new folder adds today's setup step (README, .gitignore, `git init`) and a
 * review of exactly what will be written before anything touches the disk.
 */
type Place = 'nexus' | 'existing' | 'new'
type Step = 'place' | 'details' | 'setup' | 'review' | 'done'

const GITIGNORE_OPTIONS: { value: NewProjectGitignoreTemplate; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'general', label: 'General (OS files, logs, .env)' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' }
]

/** Names for the project palette, so a colour swatch has an accessible name. */
const COLOR_NAMES: Record<string, string> = {
  '#3b82f6': 'Blue',
  '#8b5cf6': 'Violet',
  '#ec4899': 'Pink',
  '#f59e0b': 'Amber',
  '#10b981': 'Emerald',
  '#ef4444': 'Red',
  '#06b6d4': 'Cyan',
  '#f97316': 'Orange',
  '#84cc16': 'Lime',
  '#6366f1': 'Indigo'
}

function stepsFor(place: Place): Exclude<Step, 'done'>[] {
  return place === 'new' ? ['place', 'details', 'setup', 'review'] : ['place', 'details']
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
  const [step, setStep] = useState<Step>('place')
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

  // The name defaults to the folder's, until the human types their own.
  const folderLabel =
    place === 'existing' ? baseName(existingPath) : place === 'new' ? folderName : ''
  useEffect(() => {
    if (!nameTouched) setName(folderLabel)
  }, [folderLabel, nameTouched])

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

  const steps = stepsFor(place)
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
    step === 'place' ? placeReady : step === 'details' ? trimmedName.length > 0 : true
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
        folder: folderRequest()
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
    if (isLastStep) void create()
    else setStep(steps[stepIndex + 1])
  }

  const finished = step === 'done'
  const createdFolder = result ? projectFolder(result.project) : null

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
        {isLastStep ? 'Create project' : 'Next'}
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
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'place' && (
          <>
            <RadioGroup legend="Where does this project live?">
              <Radio
                name="new-project-place"
                label="Just in Nexus"
                hint="For most projects: plans, tasks and documents, with nothing on disk to manage. You can link a folder later."
                checked={place === 'nexus'}
                onChange={() => setPlace('nexus')}
                data-autofocus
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
            <fieldset className="nexus-newproject-colors">
              <legend>Colour</legend>
              {(defaults?.colors ?? []).map((option) => (
                <label key={option} className="nexus-newproject-color">
                  <input
                    type="radio"
                    name="new-project-color"
                    checked={color === option}
                    onChange={() => setColor(option)}
                    aria-label={COLOR_NAMES[option.toLowerCase()] ?? option}
                  />
                  <span style={{ backgroundColor: option }} aria-hidden="true" />
                </label>
              ))}
            </fieldset>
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
                  ? 'Agent sessions work on isolated branches forked from your repository, so they need one.'
                  : 'Git was not found on this PC. Install it, then initialize the folder later.'
              }
              checked={initGit}
              disabled={!gitAvailable}
              onChange={(event) => setInitGit(event.target.checked)}
            />
            <Checkbox
              label="Make an initial commit"
              hint="Agent sessions fork from the latest commit, so they cannot start until one exists."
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
                      ? 'Not a repository. Agent sessions are unavailable until you run git init.'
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
                With no commit, agent sessions cannot start in this project until you make one.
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
  place: 'Where it lives',
  details: 'Name and colour',
  setup: 'Folder setup',
  review: 'Review',
  done: 'Done'
}
