import { useEffect, useRef, useState } from 'react'
import type {
  NewProjectDefaults,
  NewProjectGitignoreTemplate,
  NewProjectLocationCheck,
  NewProjectResult,
  RendererProject
} from '@shared/nexus-api'
import { ModalBackdrop } from './ModalBackdrop'
import './NewProjectWizard.css'

/**
 * Guided project creation. Unlike Settings' "Add Project", which registers a
 * folder that already exists, this makes the folder: it asks where, what to
 * call it, and how to set it up, then shows exactly what will happen before
 * anything is written to disk.
 *
 * Git is offered rather than assumed, but it is on by default and explained,
 * because agent sessions fork from the repository's HEAD and cannot start in a
 * folder that has no commit.
 */
type Step = 'location' | 'details' | 'setup' | 'review' | 'done'

const STEPS: { id: Exclude<Step, 'done'>; label: string }[] = [
  { id: 'location', label: 'Name & location' },
  { id: 'details', label: 'Details' },
  { id: 'setup', label: 'Setup' },
  { id: 'review', label: 'Create' }
]

const GITIGNORE_OPTIONS: { value: NewProjectGitignoreTemplate; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'general', label: 'General (OS files, logs, .env)' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' }
]

/** A readable default folder name: "My New App" -> "my-new-app". */
function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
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
  const [step, setStep] = useState<Step>('location')
  const [defaults, setDefaults] = useState<NewProjectDefaults | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [parentPath, setParentPath] = useState('')
  const [folderName, setFolderName] = useState('')
  const [folderTouched, setFolderTouched] = useState(false)
  const [check, setCheck] = useState<NewProjectLocationCheck | null>(null)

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

  useEffect(() => {
    if (!folderTouched) setFolderName(slugify(name))
  }, [name, folderTouched])

  // Validate the prospective path as it is typed, so "already exists" is
  // discovered on the first step and not after pressing Create.
  useEffect(() => {
    const seq = ++checkSeq.current
    const timer = setTimeout(() => {
      void (async () => {
        const res = await window.nexusAPI.checkNewProjectLocation(parentPath, folderName)
        if (seq !== checkSeq.current) return
        setCheck(res.ok ? res.value : { projectPath: '', problem: res.error })
      })()
    }, 150)
    return () => clearTimeout(timer)
  }, [parentPath, folderName])

  const browse = async () => {
    setError(null)
    const res = await window.nexusAPI.browseForFolder('Choose where to create the project')
    if (!res.ok) setError(res.error)
    else if (res.value) setParentPath(res.value)
  }

  const tags = tagsText
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)

  const trimmedName = name.trim()
  const locationReady = trimmedName.length > 0 && check !== null && check.problem === null
  const locationProblem = trimmedName.length > 0 && check?.problem ? check.problem : null
  const stepIndex = STEPS.findIndex((entry) => entry.id === step)
  const gitAvailable = defaults?.gitAvailable ?? true
  const identityMissing = gitAvailable && defaults?.gitIdentityConfigured === false

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await window.nexusAPI.createProject({
        name: trimmedName,
        parentPath,
        folderName: folderName.trim(),
        description,
        tags,
        color,
        initGit,
        addReadme,
        gitignore,
        initialCommit: initGit && initialCommit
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

  const finished = step === 'done'

  return (
    <ModalBackdrop
      className="nexus-project-detail-modal-backdrop"
      onClose={onClose}
      canDismiss={!busy}
      closeOnBackdrop={false}
    >
      <section
        className="nexus-project-detail-modal nexus-newproject-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-project-title"
      >
        <header>
          <div>
            <span className="nexus-project-task-kicker">NEW PROJECT</span>
            <h2 id="new-project-title">
              {finished ? (result?.project.name ?? 'Created') : 'Set up a project'}
            </h2>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
            {finished ? 'Close' : 'Cancel'}
          </button>
        </header>

        {!finished && (
          <ol className="nexus-newproject-steps">
            {STEPS.map((entry, index) => (
              <li
                key={entry.id}
                className={
                  index === stepIndex ? 'is-current' : index < stepIndex ? 'is-done' : undefined
                }
              >
                <span>{index + 1}</span>
                {entry.label}
              </li>
            ))}
          </ol>
        )}

        {error && (
          <p className="nexus-newproject-error" role="alert">
            {error}
          </p>
        )}

        {step === 'location' && (
          <div className="nexus-newproject-body">
            <label>
              Project name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="My new project"
                maxLength={80}
                autoFocus
              />
            </label>
            <label>
              Create it in
              <span className="nexus-newproject-row">
                <input
                  value={parentPath}
                  onChange={(event) => setParentPath(event.target.value)}
                  spellCheck={false}
                />
                <button type="button" className="btn btn-secondary" onClick={() => void browse()}>
                  Browse…
                </button>
              </span>
            </label>
            <label>
              Folder name
              <input
                value={folderName}
                onChange={(event) => {
                  setFolderTouched(true)
                  setFolderName(event.target.value)
                }}
                spellCheck={false}
              />
            </label>
            <p className="nexus-newproject-path">
              {check?.projectPath && !locationProblem ? (
                <>
                  Will be created at <code>{check.projectPath}</code>
                </>
              ) : (
                ' '
              )}
            </p>
            {locationProblem && (
              <p className="nexus-newproject-warning" role="alert">
                {locationProblem}
              </p>
            )}
          </div>
        )}

        {step === 'details' && (
          <div className="nexus-newproject-body">
            <label>
              Description <small>(optional — used for notes and the README)</small>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                autoFocus
              />
            </label>
            <label>
              Tags <small>(optional, comma separated)</small>
              <input value={tagsText} onChange={(event) => setTagsText(event.target.value)} />
            </label>
            <div className="nexus-newproject-colors" role="radiogroup" aria-label="Project color">
              <span>Color</span>
              {(defaults?.colors ?? []).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={color === option}
                  aria-label={option}
                  className={color === option ? 'is-selected' : undefined}
                  style={{ backgroundColor: option }}
                  onClick={() => setColor(option)}
                />
              ))}
            </div>
          </div>
        )}

        {step === 'setup' && (
          <div className="nexus-newproject-body">
            <label className="nexus-newproject-check">
              <input
                type="checkbox"
                checked={initGit}
                disabled={!gitAvailable}
                onChange={(event) => setInitGit(event.target.checked)}
              />
              <span>
                Initialize a Git repository
                <small>
                  {gitAvailable
                    ? 'Agent sessions work on isolated branches forked from your repository, so they need one.'
                    : 'Git was not found on this machine. Install it, then initialize the folder later.'}
                </small>
              </span>
            </label>
            <label className="nexus-newproject-check">
              <input
                type="checkbox"
                checked={initGit && initialCommit}
                disabled={!initGit}
                onChange={(event) => setInitialCommit(event.target.checked)}
              />
              <span>
                Make an initial commit
                <small>
                  Agent sessions fork from HEAD, so they cannot start until a commit exists.
                </small>
              </span>
            </label>
            {initGit && identityMissing && (
              <p className="nexus-newproject-warning">
                Git has no <code>user.name</code> / <code>user.email</code> set, so the initial
                commit will likely fail. Set them with <code>git config --global</code> first, or
                commit later yourself.
              </p>
            )}
            <label className="nexus-newproject-check">
              <input
                type="checkbox"
                checked={addReadme}
                onChange={(event) => setAddReadme(event.target.checked)}
              />
              <span>Add a README.md</span>
            </label>
            <label>
              .gitignore
              <select
                value={gitignore}
                onChange={(event) =>
                  setGitignore(event.target.value as NewProjectGitignoreTemplate)
                }
              >
                {GITIGNORE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {step === 'review' && (
          <div className="nexus-newproject-body">
            <p>Nexus will create this folder and start watching it:</p>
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
                      ? 'Not a repository — agent sessions will be unavailable until you run git init'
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
                      .join(', ') || 'None — an empty folder'}
                  </td>
                </tr>
              </tbody>
            </table>
            {initGit && !initialCommit && (
              <p className="nexus-newproject-warning">
                With no commit, agent sessions cannot start in this project until you make one.
              </p>
            )}
          </div>
        )}

        {step === 'done' && result && (
          <div className="nexus-newproject-body">
            <p>
              Created <code>{result.project.path}</code> and added it to Nexus.
            </p>
            <ul className="nexus-newproject-list">
              {result.gitInitialized && <li>Git repository initialized</li>}
              {result.committed && <li>Initial commit made</li>}
              {result.createdFiles.map((file) => (
                <li key={file}>
                  Wrote <code>{file}</code>
                </li>
              ))}
            </ul>
            {result.warnings.map((warning) => (
              <p key={warning} className="nexus-newproject-warning" role="alert">
                {warning}
              </p>
            ))}
          </div>
        )}

        <footer className="nexus-newproject-footer">
          {!finished && stepIndex > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => setStep(STEPS[stepIndex - 1].id)}
            >
              Back
            </button>
          )}
          {!finished && step !== 'review' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || (step === 'location' && !locationReady)}
              onClick={() => setStep(STEPS[stepIndex + 1].id)}
            >
              Next
            </button>
          )}
          {step === 'review' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !locationReady}
              onClick={() => void create()}
            >
              {busy ? 'Creating…' : 'Create project'}
            </button>
          )}
          {finished && result && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onOpen(result.project)}
            >
              Open project
            </button>
          )}
        </footer>
      </section>
    </ModalBackdrop>
  )
}
