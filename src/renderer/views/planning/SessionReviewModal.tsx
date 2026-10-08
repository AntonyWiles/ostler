import React, { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import {
  HarnessSession,
  HarnessSessionBranchComparison,
  HarnessSessionDiff
} from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../project-detail/types'
import { ProvenanceBadge } from '../../components/ProvenanceBadge'
import { LiveTranscriptModal } from './LiveTranscriptModal'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { RejectWorkForm } from './RejectWorkForm'
import { ATTACHED_BY_LABEL } from './useWorkItemAttachments'
import { useConfirm } from '../../ui'

interface SessionReviewModalProps {
  id: string
  session: HarnessSession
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

  return (
    <ModalBackdrop className="nexus-project-detail-modal-backdrop" onClose={onClose}>
      <section
        className="nexus-project-detail-modal nexus-session-review-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-review-title"
      >
        <header className="nexus-harness-automation-header">
          <div>
            <span className="nexus-project-task-kicker">Review changes</span>
            <h2 id="session-review-title" className="overlay-ellipsis">
              {s.title}
            </h2>
          </div>
          <ProvenanceBadge
            provenance={s.provenance ?? 'external'}
            embeddedRuntime={s.embeddedRuntime}
          />
        </header>

        <div className="nexus-project-detail-session-info">
          <span
            className={
              s.blocked
                ? 'nexus-project-detail-session-blocked'
                : 'nexus-project-detail-session-status'
            }
          >
            {s.blocked
              ? 'Blocked — waiting on an answer'
              : s.status === 'done'
                ? 'Finished: accept or discard the changes'
                : s.statusNote || 'Running'}
          </span>
          {s.workspace && (
            <details className="nexus-project-detail-session-workspace">
              <summary>Details</summary>
              Agent workspace {s.workspace.slotId} · {s.workspace.branchName} ·{' '}
              {s.workspace.worktreePath}
            </details>
          )}
          <span className="nexus-project-detail-session-time">
            <span>
              {s.status === 'done'
                ? 'Agent finished'
                : s.lastSeenAt
                  ? `Agent last connected ${formatDistanceToNow(new Date(s.lastSeenAt))} ago`
                  : 'Agent has not connected yet'}
            </span>
            {s.workspace && diff && (
              <span className="nexus-project-detail-session-diff-stat">
                Changes <span className="nexus-diff-insertions">+{diff.insertions}</span>{' '}
                <span className="nexus-diff-deletions">-{diff.deletions}</span>
              </span>
            )}
          </span>
        </div>

        {s.attachmentsGiven && s.attachmentsGiven.length > 0 && (
          <div className="nexus-session-attachments-given">
            <strong>Attachments given</strong>
            <ul>
              {s.attachmentsGiven.map((entry) => {
                const current = currentRevisions[entry.libraryItemId]
                // An external session downloads each file itself; an embedded one had copies from the start.
                const fetches = (s.attachmentFetches ?? []).filter(
                  (fetch) => fetch.libraryItemId === entry.libraryItemId
                )
                return (
                  <li key={entry.libraryItemId}>
                    <span>{entry.title}</span>
                    <span className="nexus-session-attachment-meta">
                      {' '}
                      r{entry.revision} · attached by {ATTACHED_BY_LABEL[entry.attachedBy]}
                    </span>
                    {typeof current === 'number' && current > entry.revision && (
                      <span className="badge badge-warning">changed since (now r{current})</span>
                    )}
                    {current === null && (
                      <span className="nexus-session-attachment-meta"> · since deleted</span>
                    )}
                    {s.provenance === 'external' && (
                      <span
                        className="nexus-session-attachment-meta"
                        title={fetches
                          .map(
                            (fetch) =>
                              `${new Date(fetch.fetchedAt).toLocaleString()} (${fetch.form})`
                          )
                          .join('\n')}
                      >
                        {fetches.length === 0
                          ? ' · not fetched'
                          : ` · fetched ${formatDistanceToNow(new Date(fetches[fetches.length - 1].fetchedAt), { addSuffix: true })}${fetches.length > 1 ? ` (${fetches.length} times)` : ''}`}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <div className="nexus-harness-session-actions">
          <button
            type="button"
            disabled={harnessBusy}
            className="nexus-harness-small-button"
            title={
              s.provenance === 'embedded'
                ? 'Watch what this built-in agent is doing, live'
                : 'Read what this agent did'
            }
            onClick={() => setShowTranscript(true)}
          >
            {s.provenance === 'embedded' && s.status !== 'done'
              ? 'Live transcript…'
              : 'Transcript…'}
          </button>
          {s.workspace && s.status !== 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button"
              title="Opens this agent workspace in the Code tab (labelled Low integrity on Windows, so it can't write outside it)"
              onClick={() =>
                openCodeWorkspace({
                  label: `${s.title} (${s.workspace!.slotId})`,
                  path: s.workspace!.worktreePath
                })
              }
            >
              Open in Code tab
            </button>
          )}
          {s.workspace && (
            <button
              type="button"
              disabled={harnessBusy || diffLoading}
              className="nexus-harness-small-button"
              onClick={() => void toggleDiff()}
            >
              {diffLoading ? 'Loading changes…' : diffPanelOpen ? 'Hide changes' : 'View changes'}
            </button>
          )}
          {s.workspace && (
            <button
              type="button"
              // A session that finished without changing code (an
              // investigation, a question answered, work already done) is a
              // real outcome, not a stuck one: accepting it closes the
              // workspace and completes its task, so dependent work can move.
              disabled={
                harnessBusy ||
                (diff?.mergeReadiness !== 'ready' && diff?.mergeReadiness !== 'no_changes')
              }
              className="nexus-harness-small-button"
              title={
                diff?.mergeReadiness === 'ready'
                  ? `Add these changes to the ${BRAND.name} copy of your project`
                  : diff?.mergeReadinessReason || 'View the changes before you accept them.'
              }
              // No native confirm: the diff is on screen directly above, and a
              // popup that fails to surface on Windows made this button look
              // inert -- which is how sessions got stranded in review.
              onClick={() =>
                void runAndClose(() => window.nexusAPI.mergeHarnessSessionWorkspace(id, s.id))
              }
            >
              {diff?.mergeReadiness === 'needs_commit'
                ? 'Commit changes first'
                : diff?.mergeReadiness === 'no_changes'
                  ? 'Accept with no changes'
                  : 'Accept changes'}
            </button>
          )}
          {s.workspace && s.status === 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button"
              title="Opens a separate copy in the Code tab where you can resolve the conflicts. It never touches your folder."
              onClick={() =>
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
              }
            >
              Resolve conflicts…
            </button>
          )}
          {s.workspace && s.status === 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button"
              title="Send this work back with a reason, and say what should happen to the task next."
              onClick={() => setRejectOpen((open) => !open)}
            >
              {rejectOpen ? 'Cancel rejection' : 'Reject…'}
            </button>
          )}
          {s.workspace && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title={`Throw these changes away. ${discardSummary}`}
              onClick={async () => {
                const ok = await confirm({
                  title: `Discard the changes from "${s.title}"?`,
                  body: `${discardSummary} Its agent workspace is freed for the next task.`,
                  confirmLabel: 'Discard changes',
                  tone: 'danger'
                })
                if (ok)
                  void runAndClose(() => window.nexusAPI.discardHarnessSessionWorkspace(id, s.id))
              }}
            >
              Discard changes
            </button>
          )}
          {s.workspace && s.status === 'done' && (
            <button
              type="button"
              disabled={harnessBusy || branchComparisonLoading}
              className="nexus-harness-small-button"
              title={`Read-only: compares this agent's work with your project's default branch. ${BRAND.name} never pushes or opens a pull request itself.`}
              onClick={() => void toggleBranchComparison()}
            >
              {branchComparisonLoading
                ? 'Comparing…'
                : branchComparison
                  ? 'Hide comparison'
                  : 'Compare to default branch'}
            </button>
          )}
          {s.status !== 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title="It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them."
              onClick={async () => {
                const ok = await confirm({
                  title: 'Stop this agent?',
                  body: 'It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them.',
                  confirmLabel: 'Stop agent',
                  tone: 'danger'
                })
                if (!ok) return
                // Deliberately not runAndClose: the modal stays open so the
                // transcript is still there to read once the agent halts.
                void runHarnessAction(() => window.nexusAPI.stopEmbeddedHarnessSession(id, s.id))
              }}
            >
              Stop agent
            </button>
          )}
          {s.status !== 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title="Use this only if the agent run is stuck."
              onClick={async () => {
                const ok = await confirm({
                  title: `Force end the agent run "${s.title}"?`,
                  body: 'It ends straight away without the agent finishing up. Use this only if the agent run is stuck.',
                  confirmLabel: 'Force end run',
                  tone: 'danger'
                })
                if (ok) void runAndClose(() => window.nexusAPI.forceEndHarnessSession(id, s.id))
              }}
            >
              Force end
            </button>
          )}
        </div>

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

        {diffPanelOpen && diff && (
          <div className="nexus-project-detail-session-diff">
            <p>
              <strong>{plural(diff.filesChanged, 'file')}</strong> changed,{' '}
              <span className="nexus-diff-insertions">+{diff.insertions}</span>{' '}
              <span className="nexus-diff-deletions">-{diff.deletions}</span>
            </p>
            {diff.files.length > 0 ? (
              <ul className="nexus-project-detail-diff-file-list">
                {diff.files.map((f) => (
                  <li key={f.path}>
                    <code>{f.path}</code>
                    {f.binary ? (
                      <span> (binary)</span>
                    ) : (
                      <span>
                        {' '}
                        <span className="nexus-diff-insertions">+{f.insertions}</span>{' '}
                        <span className="nexus-diff-deletions">-{f.deletions}</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="nexus-project-detail-empty">No changes yet.</p>
            )}
            {diff.patch && (
              <>
                <DiffPatchView patch={diff.patch} />
                {diff.patchTruncated && (
                  <p className="nexus-project-detail-empty">
                    Showing only the start of the changes; the rest is too long to preview.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {branchComparison && (
          <div className="nexus-project-detail-session-diff">
            {branchComparison.available ? (
              <>
                <p>
                  This agent's work is{' '}
                  <span className="nexus-diff-insertions">{branchComparison.ahead} ahead</span> /{' '}
                  <span className="nexus-diff-deletions">{branchComparison.behind} behind</span> of{' '}
                  <strong>{branchComparison.defaultBranch}</strong>
                  {branchComparison.usedRemoteFetch ? ' (freshly fetched from origin)' : ''}.
                </p>
                <details>
                  <summary>Details</summary>
                  Branch <code>{branchComparison.sessionBranch}</code>
                </details>
                {branchComparison.message && (
                  <p className="nexus-project-detail-empty">{branchComparison.message}</p>
                )}
                <p className="nexus-project-detail-harness-help">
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
                    <div key={field} className="nexus-project-detail-copy-command">
                      <span>{label}:</span>
                      <code>{command}</code>
                      <button
                        type="button"
                        className="nexus-harness-small-button"
                        onClick={() => void copyCommand(command)}
                      >
                        {copiedCommand === command ? 'Copied!' : 'Copy'}
                      </button>
                    </div>
                  )
                })}
              </>
            ) : (
              <p className="nexus-project-detail-empty">
                {branchComparison.message || "Couldn't compare with the default branch."}
              </p>
            )}
          </div>
        )}

        <div className="nexus-project-detail-modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </section>

      {showTranscript && (
        <LiveTranscriptModal projectId={id} session={s} onClose={() => setShowTranscript(false)} />
      )}
    </ModalBackdrop>
  )
}

/** Renders a bounded unified diff patch with per-line add/remove/context coloring. */
function DiffPatchView({ patch }: { patch: string }): React.ReactElement {
  const lines = patch.split('\n')
  return (
    <pre className="nexus-project-detail-diff-patch">
      {lines.map((line, i) => {
        let className = 'nexus-diff-line-context'
        if (line.startsWith('+++') || line.startsWith('---')) {
          className = 'nexus-diff-line-file-header'
        } else if (line.startsWith('@@')) {
          className = 'nexus-diff-line-hunk-header'
        } else if (line.startsWith('+')) {
          className = 'nexus-diff-line-add'
        } else if (line.startsWith('-')) {
          className = 'nexus-diff-line-remove'
        } else if (line.startsWith('diff --git') || line.startsWith('index ')) {
          className = 'nexus-diff-line-file-header'
        }
        return (
          <div key={i} className={className}>
            {line.length > 0 ? line : ' '}
          </div>
        )
      })}
    </pre>
  )
}
