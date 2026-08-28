import React, { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import {
  HarnessProjectState,
  HarnessSession,
  HarnessSessionBranchComparison,
  HarnessSessionDiff
} from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../types'
import { ProvenanceBadge } from '../../../components/ProvenanceBadge'
import { LiveTranscriptModal } from './LiveTranscriptModal'

interface ActiveSessionsSectionProps {
  id: string
  harnessState: HarnessProjectState
  reviewSessions: HarnessSession[]
  harnessBusy: boolean
  setHarnessError: (err: string | null) => void
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
}

export function ActiveSessionsSection({
  id,
  harnessState,
  reviewSessions,
  harnessBusy,
  setHarnessError,
  openCodeWorkspace,
  runHarnessAction
}: ActiveSessionsSectionProps) {
  const [sessionDiffs, setSessionDiffs] = useState<Record<string, HarnessSessionDiff>>({})
  const [diffLoadingFor, setDiffLoadingFor] = useState<Record<string, boolean>>({})
  const [diffPanelOpenFor, setDiffPanelOpenFor] = useState<Record<string, boolean>>({})
  const [branchComparisons, setBranchComparisons] = useState<
    Record<string, HarnessSessionBranchComparison>
  >({})
  const [branchComparisonLoadingFor, setBranchComparisonLoadingFor] = useState<string | null>(null)
  const [copiedCommandFor, setCopiedCommandFor] = useState<string | null>(null)
  const [selectedTranscriptSession, setSelectedTranscriptSession] = useState<HarnessSession | null>(
    null
  )

  const fetchSessionDiff = async (sessionId: string) => {
    setDiffLoadingFor((prev) => ({ ...prev, [sessionId]: true }))
    try {
      const result = await window.nexusAPI.getHarnessSessionDiff(id, sessionId)
      if (result.ok) setSessionDiffs((prev) => ({ ...prev, [sessionId]: result.value }))
    } finally {
      setDiffLoadingFor((prev) => ({ ...prev, [sessionId]: false }))
    }
  }

  // Always-visible per-session +/- stat: fetch once as soon as a session with
  // a workspace appears, independent of whether its file-list panel is open.
  useEffect(() => {
    for (const s of [...harnessState.activeSessions, ...reviewSessions]) {
      if (s.workspace && !sessionDiffs[s.id] && !diffLoadingFor[s.id]) void fetchSessionDiff(s.id)
    }
  }, [harnessState.activeSessions, reviewSessions])

  const toggleSessionDiff = async (sessionId: string) => {
    if (diffPanelOpenFor[sessionId]) {
      setDiffPanelOpenFor((prev) => ({ ...prev, [sessionId]: false }))
      return
    }
    setDiffPanelOpenFor((prev) => ({ ...prev, [sessionId]: true }))
    if (sessionDiffs[sessionId]) return
    setHarnessError(null)
    try {
      await fetchSessionDiff(sessionId)
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to load diff')
    }
  }

  const toggleBranchComparison = async (sessionId: string) => {
    if (branchComparisons[sessionId]) {
      setBranchComparisons((prev) => {
        const next = { ...prev }
        delete next[sessionId]
        return next
      })
      return
    }
    setBranchComparisonLoadingFor(sessionId)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.getHarnessSessionBranchComparison(id, sessionId)
      if (!result.ok) {
        setHarnessError(result.error || 'Failed to load branch comparison')
        return
      }
      setBranchComparisons((prev) => ({ ...prev, [sessionId]: result.value }))
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to load branch comparison')
    } finally {
      setBranchComparisonLoadingFor(null)
    }
  }

  const copyCommand = async (sessionId: string, command: string) => {
    try {
      await navigator.clipboard.writeText(command)
      setCopiedCommandFor(`${sessionId}:${command}`)
      window.setTimeout(() => setCopiedCommandFor(null), 1500)
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to copy to clipboard')
    }
  }

  const confirmDiscardWorkspace = (session: HarnessSession): boolean => {
    const diff = sessionDiffs[session.id]
    const changes = diff
      ? diff.filesChanged === 0
        ? `No changes relative to ${diff.baseBranch} will be lost.`
        : `${diff.filesChanged} changed ${diff.filesChanged === 1 ? 'file' : 'files'} will be permanently discarded.`
      : 'Review the diff before discarding if you need to keep any session changes.'
    return confirm(
      `Discard completed workspace for "${session.title}"?\n\n${changes}\n\nThis removes only this finished session's isolated branch and workspace, freeing ${session.workspace?.slotId ?? 'a'} slot. It does not start, remove, or change any queued task.`
    )
  }

  return (
    <div className="nexus-project-detail-agent-section">
      <h3>Sessions</h3>
      {reviewSessions.length > 0 && (
        <p className="nexus-project-detail-harness-help">
          <strong>
            {reviewSessions.length} completed workspace
            {reviewSessions.length === 1 ? '' : 's'} awaiting review
          </strong>{' '}
          — inspect the diff, then merge or discard each one to release its slot. Discarding removes
          only that old workspace; it never deletes a queued task.
        </p>
      )}
      {harnessState.activeSessions.length + reviewSessions.length > 0 ? (
        <ul className="nexus-project-detail-session-list">
          {[...harnessState.activeSessions, ...reviewSessions].map((s) => (
            <li key={s.id} id={`harness-session-${s.id}`}>
              <div className="nexus-project-detail-session-info">
                <div className="nexus-project-detail-session-title-row">
                  <strong>{s.title}</strong>
                  <ProvenanceBadge
                    provenance={s.provenance ?? 'external'}
                    embeddedRuntime={s.embeddedRuntime}
                  />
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
                </div>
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
                  {s.workspace && sessionDiffs[s.id] && (
                    <span className="nexus-project-detail-session-diff-stat">
                      Diff{' '}
                      <span className="nexus-diff-insertions">
                        +{sessionDiffs[s.id].insertions}
                      </span>{' '}
                      <span className="nexus-diff-deletions">-{sessionDiffs[s.id].deletions}</span>
                    </span>
                  )}
                </span>
              </div>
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
                onClick={() => setSelectedTranscriptSession(s)}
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
                  disabled={harnessBusy || diffLoadingFor[s.id]}
                  className="nexus-harness-small-button"
                  onClick={() => toggleSessionDiff(s.id)}
                >
                  {diffLoadingFor[s.id]
                    ? 'Loading diff…'
                    : diffPanelOpenFor[s.id]
                      ? 'Hide diff'
                      : 'View diff'}
                </button>
              )}
              {s.workspace && (
                <button
                  type="button"
                  disabled={harnessBusy}
                  className="nexus-harness-small-button"
                  title={`git merge --no-ff ${s.workspace.branchName} into ${s.workspace.baseBranch}`}
                  onClick={() => {
                    if (
                      !confirm(
                        `Merge "${s.workspace!.branchName}" into Nexus's private "${s.workspace!.baseBranch}" integration branch? Your checked-out project is not changed.`
                      )
                    )
                      return
                    runHarnessAction(() => window.nexusAPI.mergeHarnessSessionWorkspace(id, s.id))
                  }}
                >
                  Accept into Nexus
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
              {s.workspace && (
                <button
                  type="button"
                  disabled={harnessBusy}
                  className="nexus-harness-small-button nexus-harness-danger"
                  onClick={() => {
                    if (!confirmDiscardWorkspace(s)) return
                    runHarnessAction(() => window.nexusAPI.discardHarnessSessionWorkspace(id, s.id))
                  }}
                >
                  Discard &amp; free slot
                </button>
              )}
              {s.workspace && s.status === 'done' && (
                <button
                  type="button"
                  disabled={harnessBusy || branchComparisonLoadingFor === s.id}
                  className="nexus-harness-small-button"
                  title="Read-only: compares this finished branch to the project's default branch. Nexus never pushes or opens a PR itself."
                  onClick={() => toggleBranchComparison(s.id)}
                >
                  {branchComparisonLoadingFor === s.id
                    ? 'Comparing…'
                    : branchComparisons[s.id]
                      ? 'Hide PR comparison'
                      : 'Compare to default branch'}
                </button>
              )}
              {s.status !== 'done' && (
                <button
                  type="button"
                  disabled={harnessBusy}
                  className="nexus-harness-small-button nexus-harness-danger"
                  onClick={() => {
                    if (!confirm(`Force-end session "${s.title}"? Use this only if it's stuck.`))
                      return
                    runHarnessAction(() => window.nexusAPI.forceEndHarnessSession(id, s.id))
                  }}
                >
                  Force end
                </button>
              )}
              </div>
              {diffPanelOpenFor[s.id] && sessionDiffs[s.id] && (
                <div className="nexus-project-detail-session-diff">
                  <p>
                    <strong>{sessionDiffs[s.id].filesChanged}</strong> file
                    {sessionDiffs[s.id].filesChanged === 1 ? '' : 's'} changed,{' '}
                    <span className="nexus-diff-insertions">+{sessionDiffs[s.id].insertions}</span>{' '}
                    <span className="nexus-diff-deletions">-{sessionDiffs[s.id].deletions}</span> (
                    {sessionDiffs[s.id].branchName} vs {sessionDiffs[s.id].baseBranch})
                  </p>
                  {sessionDiffs[s.id].files.length > 0 ? (
                    <ul className="nexus-project-detail-diff-file-list">
                      {sessionDiffs[s.id].files.map((f) => (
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
                      No changes yet relative to {sessionDiffs[s.id].baseBranch}.
                    </p>
                  )}
                  {sessionDiffs[s.id].patch && (
                    <>
                      <DiffPatchView patch={sessionDiffs[s.id].patch} />
                      {sessionDiffs[s.id].patchTruncated && (
                        <p className="nexus-project-detail-empty">
                          Patch preview truncated — showing a bounded excerpt only.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
              {branchComparisons[s.id] && (
                <div className="nexus-project-detail-session-diff">
                  {branchComparisons[s.id].available ? (
                    <>
                      <p>
                        <strong>{branchComparisons[s.id].sessionBranch}</strong> is{' '}
                        <span className="nexus-diff-insertions">
                          {branchComparisons[s.id].ahead} ahead
                        </span>{' '}
                        /{' '}
                        <span className="nexus-diff-deletions">
                          {branchComparisons[s.id].behind} behind
                        </span>{' '}
                        of <strong>{branchComparisons[s.id].defaultBranch}</strong>
                        {branchComparisons[s.id].usedRemoteFetch
                          ? ' (freshly fetched from origin)'
                          : ''}
                        .
                      </p>
                      {branchComparisons[s.id].message && (
                        <p className="nexus-project-detail-empty">
                          {branchComparisons[s.id].message}
                        </p>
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
                        const command = branchComparisons[s.id][field]
                        if (!command) return null
                        return (
                          <div key={field} className="nexus-project-detail-copy-command">
                            <span>{label}:</span>
                            <code>{command}</code>
                            <button
                              type="button"
                              className="nexus-harness-small-button"
                              onClick={() => copyCommand(s.id, command)}
                            >
                              {copiedCommandFor === `${s.id}:${command}` ? 'Copied!' : 'Copy'}
                            </button>
                          </div>
                        )
                      })}
                    </>
                  ) : (
                    <p className="nexus-project-detail-empty">
                      {branchComparisons[s.id].message || 'Comparison unavailable.'}
                    </p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="nexus-project-detail-empty">No active sessions.</p>
      )}
      {selectedTranscriptSession && (
        <LiveTranscriptModal
          projectId={id}
          session={selectedTranscriptSession}
          onClose={() => setSelectedTranscriptSession(null)}
        />
      )}
    </div>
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
            {line.length > 0 ? line : ' '}
          </div>
        )
      })}
    </pre>
  )
}
