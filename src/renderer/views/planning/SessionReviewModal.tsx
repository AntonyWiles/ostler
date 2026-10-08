import { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import {
  HarnessSession,
  HarnessSessionBranchComparison,
  HarnessSessionDiff,
  HarnessTask
} from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../project-detail/types'
import { ProvenanceBadge } from '../../components/ProvenanceBadge'
import { LiveTranscriptModal } from './LiveTranscriptModal'
import { DiffPatch, DiffStat } from '../../components/DiffPatch'
import { AgentReportModal } from './AgentReportModal'
import { RejectWorkForm } from './RejectWorkForm'
import { ATTACHED_BY_LABEL } from './useWorkItemAttachments'
import { Badge, Button, Dialog, InlineAlert, Menu, useConfirm, type MenuEntry } from '../../ui'
import { Copy, Eye, FileDiff, FolderCode, ScrollText } from '../../ui/icons'
import './planning-dialogs.css'
import './AgentsView.css'

interface SessionReviewModalProps {
  id: string
  session: HarnessSession
  /** The queued task this session worked on, for its completion report. */
  task?: HarnessTask | null
  harnessBusy: boolean
  setHarnessError: (err: string | null) => void
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
  onClose: () => void
}

/**
 * Single-session workspace review, opened from a "Review workspace" button
 * wherever a task references a claiming session (task list, execution
 * queue). Replaces the old always-visible Sessions sub-tab list -- the same
 * inspect/merge/discard actions, scoped to just the one session someone
 * actually clicked into.
 */
export function SessionReviewModal({
  id,
  session: s,
  task,
  harnessBusy,
  setHarnessError,
  openCodeWorkspace,
  runHarnessAction,
  onClose
}: SessionReviewModalProps) {
  const confirm = useConfirm()
  const [diff, setDiff] = useState<HarnessSessionDiff | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffPanelOpen, setDiffPanelOpen] = useState(false)
  const [branchComparison, setBranchComparison] = useState<HarnessSessionBranchComparison | null>(
    null
  )
  const [branchComparisonLoading, setBranchComparisonLoading] = useState(false)
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null)
  const [showTranscript, setShowTranscript] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  // Current revisions of the attachments this session was given, for "changed since".
  const [currentRevisions, setCurrentRevisions] = useState<Record<string, number | null>>({})
  useEffect(() => {
    const given = s.attachmentsGiven ?? []
    if (given.length === 0) return
    let live = true
    void Promise.all(
      given.map(async (entry) => {
        const result = await window.nexusAPI.getLibraryItem(id, entry.libraryItemId)
        return [entry.libraryItemId, result.ok ? result.value.revision : null] as const
      })
    ).then((pairs) => {
      if (live) setCurrentRevisions(Object.fromEntries(pairs))
    })
    return () => {
      live = false
    }
  }, [id, s.id, s.attachmentsGiven])

  const fetchDiff = async () => {
    setDiffLoading(true)
    try {
      const result = await window.nexusAPI.getHarnessSessionDiff(id, s.id)
      if (result.ok) setDiff(result.value)
    } finally {
      setDiffLoading(false)
    }
  }

  // Always-visible +/- stat: fetch as soon as the modal opens for a session with a workspace.
  useEffect(() => {
    if (s.workspace && !diff && !diffLoading) void fetchDiff()
  }, [s.id])

  const toggleDiff = async () => {
    if (diffPanelOpen) {
      setDiffPanelOpen(false)
      return
    }
    setDiffPanelOpen(true)
    if (diff) return
    setHarnessError(null)
    try {
      await fetchDiff()
    } catch (error) {
      setHarnessError(
        error instanceof Error ? error.message : "Couldn't load the changes. Try again."
      )
    }
  }

  const toggleBranchComparison = async () => {
    if (branchComparison) {
      setBranchComparison(null)
      return
    }
    setBranchComparisonLoading(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.getHarnessSessionBranchComparison(id, s.id)
      if (!result.ok) {
        setHarnessError(result.error || "Couldn't compare with the default branch. Try again.")
        return
      }
      setBranchComparison(result.value)
    } catch (error) {
      setHarnessError(
        error instanceof Error
          ? error.message
          : "Couldn't compare with the default branch. Try again."
      )
    } finally {
      setBranchComparisonLoading(false)
    }
  }

  const copyCommand = async (command: string) => {
    // Through main: web content has no clipboard permission (electron/app/security.ts).
    const copied = await window.nexusAPI.copyText(command)
    if (!copied.ok) {
      setHarnessError(copied.error)
      return
    }
    setCopiedCommand(command)
    window.setTimeout(() => setCopiedCommand(null), 1500)
  }

  /**
   * What a discard loses, in the button's tooltip and in its confirmation.
   */
  const discardSummary = diff
    ? diff.filesChanged === 0
      ? 'The agent made no changes, so nothing is lost.'
      : `${plural(diff.filesChanged, 'changed file')} will be permanently discarded.`
    : 'Look at the changes before you discard them if you might want to keep any.'

  const runAndClose = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    const succeeded = await runHarnessAction(action)
    if (succeeded) onClose()
  }

  const finished = s.status === 'done'
  const acceptReady = diff?.mergeReadiness === 'ready' || diff?.mergeReadiness === 'no_changes'
  const acceptLabel =
    diff?.mergeReadiness === 'needs_commit'
      ? 'Commit changes first'
      : diff?.mergeReadiness === 'no_changes'
        ? 'Accept with no changes'
        : 'Accept changes'
  const acceptConsequence =
    diff?.mergeReadiness === 'ready'
      ? `Add these changes to the ${BRAND.name} copy of your project`
      : diff?.mergeReadinessReason || 'View the changes before you accept them.'

  const discard = async () => {
    const ok = await confirm({
      title: `Discard the changes from "${s.title}"?`,
      body: `${discardSummary} Its agent workspace is freed for the next task.`,
      confirmLabel: 'Discard changes',
      tone: 'danger'
    })
    if (ok) void runAndClose(() => window.nexusAPI.discardHarnessSessionWorkspace(id, s.id))
  }

  const stopAgent = async () => {
    const ok = await confirm({
      title: 'Stop this agent?',
      body: 'It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them.',
      confirmLabel: 'Stop agent',
      tone: 'danger'
    })
    if (!ok) return
    // Deliberately not runAndClose: the dialog stays open so the
    // transcript is still there to read once the agent halts.
    void runHarnessAction(() => window.nexusAPI.stopEmbeddedHarnessSession(id, s.id))
  }

  const forceEnd = async () => {
    const ok = await confirm({
      title: `Force end the agent run "${s.title}"?`,
      body: 'It ends straight away without the agent finishing up. Use this only if the agent run is stuck.',
      confirmLabel: 'Force end run',
      tone: 'danger'
    })
    if (ok) void runAndClose(() => window.nexusAPI.forceEndHarnessSession(id, s.id))
  }

  const resolveConflicts = () =>
    runHarnessAction(async () => {
      const result = await window.nexusAPI.prepareHarnessMergeReview(id, s.id)
      if (result.ok) {
        openCodeWorkspace({
          label: `${s.title} (resolve conflicts)`,
          path: result.value.worktreePath
        })
        setHarnessError(
          result.value.conflictFiles.length
            ? `Opened conflicts to resolve in: ${result.value.conflictFiles.join(', ')}`
            : 'Opened a copy to resolve conflicts in. Resolve and commit there, then apply it yourself.'
        )
      }
      return result
    })

  // Running sessions: stopping and force-ending are the emergency actions.
  const emergency: MenuEntry[] = finished
    ? []
    : [
        {
          type: 'group',
          label: 'Emergency',
          items: [
            {
              label: 'Stop agent',
              tone: 'danger',
              hint: 'It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them.',
              disabled: harnessBusy,
              onSelect: () => void stopAgent()
            },
            {
              label: 'Force end',
              tone: 'danger',
              hint: 'Use this only if the agent run is stuck.',
              disabled: harnessBusy,
              onSelect: () => void forceEnd()
            }
          ]
        }
      ]

  const footer = (
    <>
      {emergency.length > 0 && (
        <Menu
          label="Emergency actions"
          items={emergency}
          placement="top-start"
          renderTrigger={(trigger) => (
            <Button {...trigger} variant="ghost" className="agents-danger-text">
              Emergency…
            </Button>
          )}
        />
      )}
      <span className="session-review__spacer" />
      <Button variant="ghost" onClick={onClose}>
        Close
      </Button>
      {s.workspace && finished && (
        <Button
          variant="secondary"
          disabled={harnessBusy}
          title="Send this work back with a reason, and say what should happen to the task next."
          onClick={() => setRejectOpen((open) => !open)}
        >
          {rejectOpen ? 'Cancel rejection' : 'Reject…'}
        </Button>
      )}
      {s.workspace && (
        <Button
          variant="danger"
          disabled={harnessBusy}
          title={`Throw these changes away. ${discardSummary}`}
          onClick={() => void discard()}
        >
          Discard changes
        </Button>
      )}
      {s.workspace && (
        <Button
          variant="primary"
          // A session that finished without changing code (an
          // investigation, a question answered, work already done) is a
          // real outcome, not a stuck one: accepting it closes the
          // workspace and completes its task, so dependent work can move.
          disabled={harnessBusy || !acceptReady}
          title={acceptConsequence}
          // No confirm: the changes are on screen, and a popup that failed to
          // surface on Windows made this button look inert -- which is how
          // sessions got stranded in review.
          onClick={() =>
            void runAndClose(() => window.nexusAPI.mergeHarnessSessionWorkspace(id, s.id))
          }
        >
          {acceptLabel}
        </Button>
      )}
    </>
  )

  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        title={s.title}
        description={
          s.blocked
            ? 'Blocked — waiting on an answer'
            : finished
              ? 'Finished: accept or discard the changes'
              : s.statusNote || 'Running'
        }
        footer={footer}
        className="session-review"
      >
        <div className="dialog-form">
          <div className="session-review__meta">
            <ProvenanceBadge
              provenance={s.provenance ?? 'external'}
              embeddedRuntime={s.embeddedRuntime}
            />
            <span>
              {finished
                ? 'Agent finished'
                : s.lastSeenAt
                  ? `Agent last connected ${formatDistanceToNow(new Date(s.lastSeenAt))} ago`
                  : 'Agent has not connected yet'}
            </span>
            {s.workspace && diff && (
              <span>
                Changes <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
              </span>
            )}
            {s.workspace && (
              <details>
                <summary>Details</summary>
                Agent workspace {s.workspace.slotId} · {s.workspace.branchName} ·{' '}
                {s.workspace.worktreePath}
              </details>
            )}
          </div>

          <div className="session-review__tools">
            <Button
              variant="secondary"
              size="sm"
              icon={Eye}
              disabled={harnessBusy}
              title={
                s.provenance === 'embedded'
                  ? 'Watch what this built-in agent is doing, live'
                  : 'Read what this agent did'
              }
              onClick={() => setShowTranscript(true)}
            >
              {s.provenance === 'embedded' && !finished ? 'Live transcript…' : 'Transcript…'}
            </Button>
            {s.workspace && !finished && (
              <Button
                variant="secondary"
                size="sm"
                icon={FolderCode}
                disabled={harnessBusy}
                title="Opens this agent workspace in the Code tab (labelled Low integrity on Windows, so it can't write outside it)"
                onClick={() =>
                  openCodeWorkspace({
                    label: `${s.title} (${s.workspace!.slotId})`,
                    path: s.workspace!.worktreePath
                  })
                }
              >
                Open in Code tab
              </Button>
            )}
            {s.workspace && finished && (
              <Button
                variant="secondary"
                size="sm"
                disabled={harnessBusy}
                title="Opens a separate copy in the Code tab where you can resolve the conflicts. It never touches your folder."
                onClick={() => void resolveConflicts()}
              >
                Resolve conflicts…
              </Button>
            )}
            {s.workspace && finished && (
              <Button
                variant="secondary"
                size="sm"
                disabled={harnessBusy || branchComparisonLoading}
                title={`Read-only: compares this agent's work with your project's default branch. ${BRAND.name} never pushes or opens a pull request itself.`}
                onClick={() => void toggleBranchComparison()}
              >
                {branchComparisonLoading
                  ? 'Comparing…'
                  : branchComparison
                    ? 'Hide comparison'
                    : 'Compare to default branch'}
              </Button>
            )}
          </div>

          {task?.report && (
            <section className="dialog-section" aria-label="Report">
              <h3 className="dialog-section__title">Report</h3>
              {task.report.missing ? (
                <InlineAlert tone="warning">{task.report.summary}</InlineAlert>
              ) : (
                <p className="session-review__report">{task.report.summary}</p>
              )}
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={ScrollText}
                  onClick={() => setReportOpen(true)}
                >
                  Read the full report
                </Button>
              </div>
            </section>
          )}

          {s.workspace && (
            <section className="dialog-section" aria-label="Changes">
              <div className="session-review__section-head">
                <h3 className="dialog-section__title">Changes</h3>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={FileDiff}
                  disabled={harnessBusy || diffLoading}
                  onClick={() => void toggleDiff()}
                >
                  {diffLoading
                    ? 'Loading changes…'
                    : diffPanelOpen
                      ? 'Hide changes'
                      : 'View changes'}
                </Button>
              </div>
              {diffPanelOpen && diff && (
                <>
                  <p className="dialog-muted">
                    <strong>{plural(diff.filesChanged, 'file')}</strong> changed,{' '}
                    <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
                  </p>
                  {diff.files.length > 0 ? (
                    <ul className="session-review__files">
                      {diff.files.map((f) => (
                        <li key={f.path}>
                          <code>{f.path}</code>
                          {f.binary ? (
                            <span>(binary)</span>
                          ) : (
                            <DiffStat insertions={f.insertions} deletions={f.deletions} />
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="dialog-muted">No changes yet.</p>
                  )}
                  {diff.patch && <DiffPatch patch={diff.patch} />}
                  {diff.patch && diff.patchTruncated && (
                    <p className="dialog-muted">
                      Showing only the start of the changes; the rest is too long to preview.
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {branchComparison && (
            <section className="dialog-section" aria-label="Compared to the default branch">
              {branchComparison.available ? (
                <>
                  <p className="dialog-muted">
                    This agent's work is{' '}
                    <span className="diff-stat__add">{branchComparison.ahead} ahead</span> /{' '}
                    <span className="diff-stat__remove">{branchComparison.behind} behind</span> of{' '}
                    <strong>{branchComparison.defaultBranch}</strong>
                    {branchComparison.usedRemoteFetch ? ' (freshly fetched from origin)' : ''}.
                  </p>
                  <details>
                    <summary>Details</summary>
                    Branch <code>{branchComparison.sessionBranch}</code>
                  </details>
                  {branchComparison.message && (
                    <p className="dialog-muted">{branchComparison.message}</p>
                  )}
                  <p className="dialog-muted">
                    Copy these to run yourself; {BRAND.name} never runs them.
                  </p>
                  {(
                    [
                      ['fetchCommand', 'Fetch branch'],
                      ['diffCommand', 'Diff command'],
                      ['prCommand', 'Pull request command']
                    ] as const
                  ).map(([field, label]) => {
                    const command = branchComparison[field]
                    if (!command) return null
                    return (
                      <div key={field} className="session-review__command">
                        <span>{label}:</span>
                        <code className="agents-command">{command}</code>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={Copy}
                          onClick={() => void copyCommand(command)}
                        >
                          {copiedCommand === command ? 'Copied!' : 'Copy'}
                        </Button>
                      </div>
                    )
                  })}
                </>
              ) : (
                <p className="dialog-muted">
                  {branchComparison.message || "Couldn't compare with the default branch."}
                </p>
              )}
            </section>
          )}

          {s.attachmentsGiven && s.attachmentsGiven.length > 0 && (
            <section className="dialog-section" aria-label="Attachments given">
              <h3 className="dialog-section__title">Attachments given</h3>
              <ul className="session-review__files">
                {s.attachmentsGiven.map((entry) => {
                  const current = currentRevisions[entry.libraryItemId]
                  // An external session downloads each file itself; an embedded one had copies from the start.
                  const fetches = (s.attachmentFetches ?? []).filter(
                    (fetch) => fetch.libraryItemId === entry.libraryItemId
                  )
                  return (
                    <li key={entry.libraryItemId}>
                      <span>{entry.title}</span>
                      <span className="dialog-muted">
                        r{entry.revision} · attached by {ATTACHED_BY_LABEL[entry.attachedBy]}
                        {current === null && ' · since deleted'}
                      </span>
                      {typeof current === 'number' && current > entry.revision && (
                        <Badge tone="warning">changed since (now r{current})</Badge>
                      )}
                      {s.provenance === 'external' && (
                        <span
                          className="dialog-muted"
                          title={fetches
                            .map(
                              (fetch) =>
                                `${new Date(fetch.fetchedAt).toLocaleString()} (${fetch.form})`
                            )
                            .join('\n')}
                        >
                          {fetches.length === 0
                            ? 'not fetched'
                            : `fetched ${formatDistanceToNow(new Date(fetches[fetches.length - 1].fetchedAt), { addSuffix: true })}${fetches.length > 1 ? ` (${fetches.length} times)` : ''}`}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {s.workspace && (
            <section className="dialog-section" aria-label="What each choice does">
              <h3 className="dialog-section__title">What each choice does</h3>
              <dl className="session-review__choices">
                <div>
                  <dt>{acceptLabel}</dt>
                  <dd>{acceptConsequence}.</dd>
                </div>
                <div>
                  <dt>Discard changes</dt>
                  <dd>{discardSummary} Its agent workspace is freed for the next task.</dd>
                </div>
                {finished && (
                  <div>
                    <dt>Reject</dt>
                    <dd>
                      Send this work back with a reason, and say what should happen to the task
                      next.
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {rejectOpen && (
            <RejectWorkForm
              busy={harnessBusy}
              onReject={(reason, disposition) =>
                void runAndClose(() =>
                  window.nexusAPI.rejectHarnessSessionWorkspace(id, s.id, reason, disposition)
                )
              }
            />
          )}
        </div>
      </Dialog>

      {showTranscript && (
        <LiveTranscriptModal projectId={id} session={s} onClose={() => setShowTranscript(false)} />
      )}
      {reportOpen && task && <AgentReportModal task={task} onClose={() => setReportOpen(false)} />}
    </>
  )
}
