import { useEffect, useState } from 'react'
import type {
  HarnessControlExport,
  ProjectRemovalArchive,
  ProjectRemovalInventory,
  ProjectRemovalPurge,
  RendererProject
} from '@shared/nexus-api'
import { Button, Dialog, InlineAlert, Skeleton, TextField } from '../../ui'
import { ChevronLeft, ChevronRight } from '../../ui/icons'
import { WizardSteps } from '../../components/WizardSteps'
import '../planning/planning-dialogs.css'
import './ProjectRemovalWizard.css'
import { formatBytes } from '../../utils/format'
import { projectFolder } from '@shared/project-folder'

/**
 * Guided removal. Removing a project destroys more than the config entry -
 * planning records, event history, transcripts, AI drafts, and the private
 * repository holding every agent commit - and a confirm() box could neither
 * show what was at stake nor offer a way to keep it.
 *
 * The steps are deliberately separate and each one is optional except the
 * last: someone who has already exported can walk past those steps, and
 * someone who only wanted to look can close the dialog at any point without
 * having changed anything.
 */
type Step = 'review' | 'agent-work' | 'archive' | 'confirm' | 'done'

const ALL_STEPS: { id: Step; label: string }[] = [
  { id: 'review', label: 'What Nexus holds' },
  { id: 'agent-work', label: 'Agent commits' },
  { id: 'archive', label: 'Records' },
  { id: 'confirm', label: 'Remove' }
]

export function ProjectRemovalWizard({
  project,
  onClose,
  onRemoved
}: {
  project: RendererProject
  onClose: () => void
  onRemoved: (purge: ProjectRemovalPurge) => void
}) {
  const [step, setStep] = useState<Step>('review')
  const [inventory, setInventory] = useState<ProjectRemovalInventory | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [controlExport, setControlExport] = useState<HarnessControlExport | null>(null)
  const [archive, setArchive] = useState<ProjectRemovalArchive | null>(null)
  const [purge, setPurge] = useState<ProjectRemovalPurge | null>(null)
  const [confirmText, setConfirmText] = useState('')
  // A project with no folder has no checkout to copy agent work into, and its
  // archive goes wherever the human chooses (D4).
  const folder = projectFolder(project)
  const STEPS = folder === null ? ALL_STEPS.filter((entry) => entry.id !== 'agent-work') : ALL_STEPS

  const loadInventory = async () => {
    const result = await window.nexusAPI.getProjectRemovalInventory(project.id)
    if (result.ok) setInventory(result.value)
    else setError(result.error)
  }

  useEffect(() => {
    void (async () => {
      setBusy(true)
      await loadInventory()
      setBusy(false)
    })()
  }, [project.id])

  /**
   * Ends one open session from here. A session left open when Nexus last
   * closed has no process behind it but still blocks removal, and until now
   * the only cure was finding it on a board that does not list it.
   */
  const endSession = async (sessionId: string, running: boolean) => {
    setBusy(true)
    setError(null)
    try {
      if (running) {
        const stop = await window.nexusAPI.stopEmbeddedHarnessSession(project.id, sessionId)
        if (!stop.ok) {
          setError(stop.error)
          return
        }
      }
      const result = await window.nexusAPI.forceEndHarnessSession(project.id, sessionId)
      if (!result.ok) {
        setError(result.error)
        return
      }
      await loadInventory()
    } finally {
      setBusy(false)
    }
  }

  const run = async <T,>(
    action: () => Promise<{ ok: boolean; value?: T | null; error?: string }>
  ) => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error ?? 'Action failed')
        return null
      }
      return (result.value ?? null) as T | null
    } finally {
      setBusy(false)
    }
  }

  const exportAgentWork = async () => {
    const value = await run<HarnessControlExport>(() =>
      window.nexusAPI.exportHarnessControlToCheckout(project.id)
    )
    if (value) setControlExport(value)
  }

  const writeArchive = async () => {
    const value = await run<ProjectRemovalArchive>(() =>
      window.nexusAPI.archiveProjectData(project.id)
    )
    if (value) setArchive(value)
  }

  const removeForever = async () => {
    const value = await run<ProjectRemovalPurge>(() => window.nexusAPI.purgeProjectData(project.id))
    if (value) {
      setPurge(value)
      setStep('done')
      onRemoved(value)
    }
  }

  const unexported = inventory?.unexportedCommits ?? 0
  const agentWorkHandled = unexported === 0 || controlExport !== null
  const stepIndex = STEPS.findIndex((entry) => entry.id === step)

  const footer =
    step === 'done' ? (
      <Button variant="primary" onClick={onClose}>
        Done
      </Button>
    ) : (
      <>
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Close
        </Button>
        {stepIndex > 0 && (
          <Button
            icon={ChevronLeft}
            disabled={busy}
            onClick={() => setStep(STEPS[stepIndex - 1].id)}
          >
            Back
          </Button>
        )}
        {step !== 'confirm' && (
          <Button
            variant="primary"
            iconEnd={ChevronRight}
            disabled={busy || !inventory || (inventory?.runningSessions ?? 0) > 0}
            onClick={() => setStep(STEPS[stepIndex + 1].id)}
          >
            Next
          </Button>
        )}
        {step === 'confirm' && (
          <Button
            variant="danger"
            loading={busy}
            disabled={busy || confirmText.trim() !== project.name}
            onClick={() => void removeForever()}
          >
            {busy ? 'Removing…' : 'Remove permanently'}
          </Button>
        )}
      </>
    )

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      canDismiss={!busy}
      closeOnBackdrop={false}
      title={step === 'done' ? `${project.name} removed` : `Remove ${project.name}`}
      description={
        step === 'done'
          ? undefined
          : `Step ${stepIndex + 1} of ${STEPS.length}: ${STEPS[stepIndex]?.label ?? ''}`
      }
      footer={footer}
      className="removal-wizard"
    >
      <div className="dialog-form">
        {step !== 'done' && (
          <WizardSteps steps={STEPS.map((entry) => entry.label)} current={stepIndex} />
        )}

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'review' && (
          <>
            {folder === null ? (
              <p className="removal-wizard__text">
                This project has no folder, so everything it has lives in Nexus. Removal deletes all
                of it:
              </p>
            ) : (
              <p className="removal-wizard__text">
                Your project files at <code>{folder}</code> are never deleted, and nothing in your
                own Git repository is changed. What removal deletes is everything Nexus itself
                accumulated about this project:
              </p>
            )}
            {!inventory &&
              (busy ? (
                <Skeleton lines={4} />
              ) : (
                <p className="dialog-muted">Inventory unavailable.</p>
              ))}
            {inventory && (
              <>
                <dl className="removal-wizard__facts">
                  <div>
                    <dt>Database records</dt>
                    <dd>
                      {inventory.totalRows} row{inventory.totalRows === 1 ? '' : 's'} across{' '}
                      {inventory.rowCounts.length} table
                      {inventory.rowCounts.length === 1 ? '' : 's'}
                    </dd>
                  </div>
                  <div>
                    <dt>Agent commits held by Nexus</dt>
                    <dd>
                      {unexported > 0
                        ? `${unexported} commit${unexported === 1 ? '' : 's'} your checkout does not have`
                        : 'None your checkout does not already have'}
                    </dd>
                  </div>
                  <div>
                    <dt>Agent session branches</dt>
                    <dd>{inventory.sessionBranches.length}</dd>
                  </div>
                  <div>
                    <dt>Private control repository</dt>
                    <dd>{inventory.controlPath ? <code>{inventory.controlPath}</code> : 'None'}</dd>
                  </div>
                  <div>
                    <dt>Library</dt>
                    <dd>
                      {inventory.libraryItemCount} item
                      {inventory.libraryItemCount === 1 ? '' : 's'} ·{' '}
                      {formatBytes(inventory.libraryBytes)} in{' '}
                      {inventory.libraryDir ? <code>{inventory.libraryDir}</code> : 'no folder'}
                    </dd>
                  </div>
                  <div>
                    <dt>AI drafts and advisories</dt>
                    <dd>
                      {inventory.aiDirectories.length} folder
                      {inventory.aiDirectories.length === 1 ? '' : 's'}
                    </dd>
                  </div>
                </dl>
                {inventory.rowCounts.length > 0 && (
                  <details className="removal-wizard__details">
                    <summary>Records by table</summary>
                    <ul className="removal-wizard__rows">
                      {inventory.rowCounts.map((entry) => (
                        <li key={entry.table}>
                          <code>{entry.table}</code>
                          <span>{entry.rows}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {inventory.openSessions.length > 0 && (
                  <InlineAlert tone="warning">
                    <p className="removal-wizard__text">
                      {inventory.runningSessions > 0
                        ? `${inventory.runningSessions} agent session${inventory.runningSessions === 1 ? ' is' : 's are'} still running and must be stopped before removal.`
                        : `${inventory.staleSessions} session${inventory.staleSessions === 1 ? '' : 's'} ${inventory.staleSessions === 1 ? 'is' : 'are'} still open in Nexus's records, but no agent is running. Nexus was closed while ${inventory.staleSessions === 1 ? 'it was' : 'they were'} open. Ending ${inventory.staleSessions === 1 ? 'it' : 'them'} here changes nothing else.`}
                    </p>
                    <ul className="removal-wizard__rows">
                      {inventory.openSessions.map((session) => (
                        <li key={session.id}>
                          <span>
                            {session.title}
                            {session.lastSeenAt && (
                              <small>
                                {' '}
                                · last seen {new Date(session.lastSeenAt).toLocaleString()}
                              </small>
                            )}
                          </span>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => void endSession(session.id, session.running)}
                          >
                            {session.running ? 'Stop agent' : 'End session'}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </InlineAlert>
                )}
                {inventory.reviewSessions > 0 && (
                  <InlineAlert tone="warning">
                    {inventory.reviewSessions} finished workspace
                    {inventory.reviewSessions === 1 ? '' : 's'} still awaiting review. Merging
                    {inventory.reviewSessions === 1 ? ' it' : ' them'} first keeps that work; the
                    next step exports only what has been merged.
                  </InlineAlert>
                )}
              </>
            )}
          </>
        )}

        {step === 'agent-work' && (
          <section className="dialog-section">
            <h3 className="dialog-section__title">Agent commits</h3>
            {unexported === 0 ? (
              <p className="removal-wizard__text">
                Nothing to export — your checkout already contains every commit Nexus holds. This
                step has nothing to do.
              </p>
            ) : (
              <>
                <p className="removal-wizard__text">
                  {unexported} commit{unexported === 1 ? '' : 's'} of agent work exist only inside
                  Nexus&apos;s private repository. Copying them puts a branch in your own checkout
                  at <code>{folder}</code>; your files and current branch are untouched, and nothing
                  is pushed.
                </p>
                <div>
                  <Button
                    variant="primary"
                    loading={busy}
                    disabled={busy || controlExport !== null}
                    onClick={() => void exportAgentWork()}
                  >
                    {controlExport ? 'Copied' : busy ? 'Copying…' : 'Copy into my checkout'}
                  </Button>
                </div>
              </>
            )}
            {controlExport && (
              <InlineAlert tone="success">
                <p className="removal-wizard__text">
                  Created <code>{controlExport.branchName}</code>, {controlExport.ahead} commit
                  {controlExport.ahead === 1 ? '' : 's'} ahead of{' '}
                  <code>{controlExport.humanBranch}</code>. Merge it when you are ready:
                </p>
                <code className="removal-wizard__command">{controlExport.mergeCommand}</code>
              </InlineAlert>
            )}
          </section>
        )}

        {step === 'archive' && (
          <section className="dialog-section">
            <h3 className="dialog-section__title">Planning records and history</h3>
            <p className="removal-wizard__text">
              {folder === null ? (
                <>
                  These are rows in Nexus&apos;s database. Nexus can write them as JSON to a folder
                  you choose before deleting them.
                </>
              ) : (
                <>
                  These are rows in Nexus&apos;s database, not Git history, so the export above does
                  not carry them. Nexus can write them into your project folder as JSON before
                  deleting them, at <code>{inventory?.archiveRoot ?? '.nexus-archive'}</code>.
                </>
              )}
              {(inventory?.libraryFileCount ?? 0) > 0 &&
                ` The archive also includes the Library's ${inventory?.libraryFileCount} file${inventory?.libraryFileCount === 1 ? '' : 's'} (${formatBytes(inventory?.libraryBytes ?? 0)}), copied into its library folder.`}
            </p>
            <div>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || archive !== null || (inventory?.totalRows ?? 0) === 0}
                onClick={() => void writeArchive()}
              >
                {archive
                  ? 'Written'
                  : busy
                    ? 'Writing…'
                    : (inventory?.totalRows ?? 0) === 0
                      ? 'Nothing to archive'
                      : folder === null
                        ? 'Choose a folder and write the archive'
                        : 'Write archive into my project folder'}
              </Button>
            </div>
            {archive && (
              <InlineAlert tone="success">
                <p className="removal-wizard__text">
                  Wrote {archive.files.length} file{archive.files.length === 1 ? '' : 's'} to{' '}
                  <code>{archive.archivePath}</code>
                  {archive.libraryFileCount > 0 &&
                    `, plus ${archive.libraryFileCount} Library file${archive.libraryFileCount === 1 ? '' : 's'} in its library folder`}
                </p>
                <ul className="removal-wizard__rows">
                  {archive.files.map((file) => (
                    <li key={file.name}>
                      <code>{file.name}</code>
                      <span>
                        {file.rows > 0 ? `${file.rows} rows · ` : ''}
                        {formatBytes(file.bytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              </InlineAlert>
            )}
          </section>
        )}

        {step === 'confirm' && (
          <section className="dialog-section">
            <h3 className="dialog-section__title">Remove {project.name} from Nexus</h3>
            <p className="removal-wizard__text">This deletes, permanently and without an undo:</p>
            <ul className="dialog-list">
              <li>
                {inventory?.totalRows ?? 0} database record
                {(inventory?.totalRows ?? 0) === 1 ? '' : 's'}
                {archive ? ' (archived)' : ' (not archived)'}
              </li>
              <li>
                Nexus&apos;s private control repository and every agent session branch in it
                {controlExport
                  ? ' (its merged work has been copied to your checkout)'
                  : unexported > 0
                    ? ` (including ${unexported} commit${unexported === 1 ? '' : 's'} not copied anywhere)`
                    : ''}
              </li>
              <li>All AI drafts, advisories, transcripts, and event history for this project</li>
              {inventory?.libraryDir && (
                <li>
                  The Library folder <code>{inventory.libraryDir}</code>:{' '}
                  {inventory.libraryFileCount} file{inventory.libraryFileCount === 1 ? '' : 's'},{' '}
                  {formatBytes(inventory.libraryBytes)}
                  {archive
                    ? archive.libraryFileCount > 0
                      ? ' (archived)'
                      : ''
                    : ' (not archived)'}
                </li>
              )}
            </ul>
            {folder !== null && (
              <p className="removal-wizard__text">
                Your project files, your Git repository, and any branch already in it are not
                touched.
              </p>
            )}
            {!agentWorkHandled && (
              <InlineAlert tone="danger">
                {unexported} commit{unexported === 1 ? '' : 's'} of agent work will be destroyed. Go
                back and copy {unexported === 1 ? 'it' : 'them'} first.
              </InlineAlert>
            )}
            {!archive && (inventory?.totalRows ?? 0) > 0 && (
              <InlineAlert tone="warning">
                Records have not been archived. Go back if you want to keep them.
              </InlineAlert>
            )}
            <TextField
              label="Type the project name to confirm"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              placeholder={project.name}
              autoFocus
            />
          </section>
        )}

        {step === 'done' && purge && (
          <section className="dialog-section">
            <p className="removal-wizard__text">
              Deleted {purge.deletedRows.reduce((sum, entry) => sum + entry.rows, 0)} database
              record(s) across {purge.deletedRows.length} table(s), and {purge.removedPaths.length}{' '}
              Nexus director
              {purge.removedPaths.length === 1 ? 'y' : 'ies'}.
            </p>
            {archive && (
              <p className="removal-wizard__text">
                Your records are at <code>{archive.archivePath}</code>.
              </p>
            )}
            {controlExport && (
              <p className="removal-wizard__text">
                Agent work is on <code>{controlExport.branchName}</code> in your checkout.
              </p>
            )}
            {purge.failedPaths.length > 0 && (
              <InlineAlert tone="warning">
                <p className="removal-wizard__text">
                  Nexus could not delete {purge.failedPaths.length} of its own folder
                  {purge.failedPaths.length === 1 ? '' : 's'}. The project is removed and its
                  records are gone; these are leftover files you can delete yourself:
                </p>
                <ul className="removal-wizard__rows">
                  {purge.failedPaths.map((entry) => (
                    <li key={entry.path}>
                      <code>{entry.path}</code>
                    </li>
                  ))}
                </ul>
              </InlineAlert>
            )}
            {folder !== null && (
              <p className="removal-wizard__text">Your project files were not touched.</p>
            )}
          </section>
        )}
      </div>
    </Dialog>
  )
}
