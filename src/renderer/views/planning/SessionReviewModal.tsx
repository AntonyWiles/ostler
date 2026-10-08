import React, { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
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
  const [diff, setDiff] = useState<HarnessSessionDiff | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffPanelOpen, setDiffPanelOpen] = useState(false)
  const [branchComparison, setBranchComparison] = useState<HarnessSessionBranchComparison | null>(
    null
  )
  const [branchComparisonLoading, setBranchComparisonLoading] = useState(false)
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null)
  const [showTranscript, setShowTranscript] = useState(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [confirmingStop, setConfirmingStop] = useState(false)
  const [confirmingForceEnd, setConfirmingForceEnd] = useState(false)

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
      setHarnessError(error instanceof Error ? error.message : 'Failed to load diff')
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
        setHarnessError(result.error || 'Failed to load branch comparison')
        return
      }
      setBranchComparison(result.value)
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to load branch comparison')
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
   * Discard is confirmed by clicking twice on the button itself. A native
   * `confirm()` does not always surface on Windows, which made these buttons
   * look inert -- the same reason Accept appeared to do nothing.
   */
  const discardSummary = diff
    ? diff.filesChanged === 0
      ? `No changes relative to ${diff.baseBranch} will be lost.`
      : `${diff.filesChanged} changed ${diff.filesChanged === 1 ? 'file' : 'files'} will be permanently discarded.`
    : 'Review the diff before discarding if you need to keep any session changes.'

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
            <span className="nexus-project-task-kicker">REVIEW WORKSPACE</span>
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
                ? 'Finished — awaiting merge or discard'
                : s.statusNote || 'Running'}
          </span>
          {s.workspace && (
            <span
              className="nexus-project-detail-session-workspace"
              title={s.workspace.worktreePath}
            >
              Workspace {s.workspace.slotId} · {s.workspace.branchName}
            </span>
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
                Diff <span className="nexus-diff-insertions">+{diff.insertions}</span>{' '}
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
                ? 'View live activity transcript for this embedded session'
                : 'View session transcript'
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
              title="Opens this session's isolated workspace in the Code tab (labeled Low integrity so it can't write outside it — Windows only)"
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
              {diffLoading ? 'Loading diff…' : diffPanelOpen ? 'Hide diff' : 'View diff'}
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
                  ? `git merge --no-ff ${s.workspace.branchName} into ${s.workspace.baseBranch}`
                  : diff?.mergeReadinessReason || 'Load the workspace review before merging.'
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
                  : 'Accept into Nexus'}
            </button>
          )}
          {s.workspace && s.status === 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button"
              title="Creates an isolated conflict-resolution worktree and opens it in the Code tab. It never touches the checked-out project branch."
              onClick={() =>
                runHarnessAction(async () => {
                  const result = await window.nexusAPI.prepareHarnessMergeReview(id, s.id)
                  if (result.ok) {
                    openCodeWorkspace({
                      label: `${s.title} (merge review)`,
                      path: result.value.worktreePath
                    })
                    setHarnessError(
                      result.value.conflictFiles.length
                        ? `Conflict review opened for: ${result.value.conflictFiles.join(', ')}`
                        : 'Conflict review workspace opened. Resolve and commit there before applying it manually.'
                    )
                  }
                  return result
                })
              }
            >
              Resolve conflict safely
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
              {rejectOpen ? 'Cancel reject' : 'Reject…'}
            </button>
          )}
          {s.workspace && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title={
                confirmingDiscard
                  ? `${discardSummary} Click again to discard for good.`
                  : `Throw this workspace away. ${discardSummary}`
              }
              onClick={() => {
                if (!confirmingDiscard) {
                  setConfirmingDiscard(true)
                  return
                }
                setConfirmingDiscard(false)
                void runAndClose(() => window.nexusAPI.discardHarnessSessionWorkspace(id, s.id))
              }}
            >
              {confirmingDiscard ? 'Click again to discard' : 'Discard & free slot'}
            </button>
          )}
          {s.workspace && s.status === 'done' && (
            <button
              type="button"
              disabled={harnessBusy || branchComparisonLoading}
              className="nexus-harness-small-button"
              title="Read-only: compares this finished branch to the project's default branch. Nexus never pushes or opens a PR itself."
              onClick={() => void toggleBranchComparison()}
            >
              {branchComparisonLoading
                ? 'Comparing…'
                : branchComparison
                  ? 'Hide PR comparison'
                  : 'Compare to default branch'}
            </button>
          )}
          {s.status !== 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title="It stops where it stands. The workspace and anything it already committed are kept, so you can still review, accept, or discard them."
              onClick={() => {
                if (!confirmingStop) {
                  setConfirmingStop(true)
                  return
                }
                setConfirmingStop(false)
                // Deliberately not runAndClose: the modal stays open so the
                // transcript is still there to read once the agent halts.
                void runHarnessAction(() => window.nexusAPI.stopEmbeddedHarnessSession(id, s.id))
              }}
            >
              {confirmingStop ? 'Click again to stop' : 'Stop agent'}
            </button>
          )}
          {s.status !== 'done' && (
            <button
              type="button"
              disabled={harnessBusy}
              className="nexus-harness-small-button nexus-harness-danger"
              title="Use this only if the session is stuck."
              onClick={() => {
                if (!confirmingForceEnd) {
                  setConfirmingForceEnd(true)
                  return
                }
                setConfirmingForceEnd(false)
                void runAndClose(() => window.nexusAPI.forceEndHarnessSession(id, s.id))
              }}
            >
              {confirmingForceEnd ? 'Click again to force end' : 'Force end'}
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
              <strong>{diff.filesChanged}</strong> file{diff.filesChanged === 1 ? '' : 's'} changed,{' '}
              <span className="nexus-diff-insertions">+{diff.insertions}</span>{' '}
              <span className="nexus-diff-deletions">-{diff.deletions}</span> ({diff.branchName} vs{' '}
              {diff.baseBranch})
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
              <p className="nexus-project-detail-empty">
                No changes yet relative to {diff.baseBranch}.
              </p>
            )}
            {diff.patch && (
              <>
                <DiffPatchView patch={diff.patch} />
                {diff.patchTruncated && (
                  <p className="nexus-project-detail-empty">
                    Patch preview truncated — showing a bounded excerpt only.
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
                  <strong>{branchComparison.sessionBranch}</strong> is{' '}
                  <span className="nexus-diff-insertions">{branchComparison.ahead} ahead</span> /{' '}
                  <span className="nexus-diff-deletions">{branchComparison.behind} behind</span> of{' '}
                  <strong>{branchComparison.defaultBranch}</strong>
                  {branchComparison.usedRemoteFetch ? ' (freshly fetched from origin)' : ''}.
                </p>
                {branchComparison.message && (
                  <p className="nexus-project-detail-empty">{branchComparison.message}</p>
                )}
                <p className="nexus-project-detail-harness-help">
                  Copy these for a human to run themselves — Nexus never executes them.
                </p>
                {(
                  [
                    ['fetchCommand', 'Fetch branch'],
                    ['diffCommand', 'Diff command'],
                    ['prCommand', 'PR command']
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
                {branchComparison.message || 'Comparison unavailable.'}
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
