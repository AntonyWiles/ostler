import { useEffect, useState, type ReactNode } from 'react'
import type { HarnessSession, HarnessSessionDiff } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { DiffStat } from '../../../components/DiffPatch'
import { Button, useConfirm } from '../../../ui'
import { RejectWorkForm } from '../../planning/RejectWorkForm'

type RunAction = (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>

/**
 * The Agents view's first section (P7.2): what is waiting on you. Agent
 * questions, answered inline (`questions`), then every finished run waiting
 * for review with its diff summary and the three verdicts: Accept changes,
 * Discard changes, and Reject with a reason. Review… opens the full dialog.
 */
export function NeedsYouSection({
  projectId,
  questions,
  reviewSessions,
  busy,
  runHarnessAction,
  openSessionReview
}: {
  projectId: string
  /** The inline question panel, or null when no agent is asking. */
  questions: ReactNode
  reviewSessions: HarnessSession[]
  busy: boolean
  runHarnessAction: RunAction
  openSessionReview: (sessionId: string) => void
}) {
  const nothing = !questions && reviewSessions.length === 0
  return (
    <section className="agents-section agents-needs-you" aria-labelledby="agents-needs-you">
      <header className="agents-section__header">
        <h3 id="agents-needs-you">Needs you</h3>
        {reviewSessions.length > 0 && (
          <span className="agents-section__meta">
            {plural(reviewSessions.length, 'run')} waiting for review
          </span>
        )}
      </header>
      {nothing && (
        <p className="agents-muted">
          Nothing needs you right now. Questions and finished runs show up here.
        </p>
      )}
      {questions}
      {reviewSessions.length > 0 && (
        <ul className="agents-list" aria-label="Runs waiting for review">
          {reviewSessions.map((session) => (
            <ReviewRow
              key={session.id}
              projectId={projectId}
              session={session}
              busy={busy}
              runHarnessAction={runHarnessAction}
              openSessionReview={openSessionReview}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function ReviewRow({
  projectId,
  session,
  busy,
  runHarnessAction,
  openSessionReview
}: {
  projectId: string
  session: HarnessSession
  busy: boolean
  runHarnessAction: RunAction
  openSessionReview: (sessionId: string) => void
}) {
  const confirm = useConfirm()
  const [diff, setDiff] = useState<HarnessSessionDiff | null>(null)
  const [diffError, setDiffError] = useState(false)
  const [rejecting, setRejecting] = useState(false)

  useEffect(() => {
    if (!session.workspace) return
    let cancelled = false
    void window.nexusAPI.getHarnessSessionDiff(projectId, session.id).then((result) => {
      if (cancelled) return
      if (result.ok) setDiff(result.value)
      else setDiffError(true)
    })
    return () => {
      cancelled = true
    }
  }, [projectId, session.id, session.workspace])

  const acceptReady = diff?.mergeReadiness === 'ready' || diff?.mergeReadiness === 'no_changes'
  const discardSummary = diff
    ? diff.filesChanged === 0
      ? 'The agent made no changes, so nothing is lost.'
      : `${plural(diff.filesChanged, 'changed file')} will be permanently discarded.`
    : 'Look at the changes before you discard them if you might want to keep any.'

  const discard = async () => {
    const ok = await confirm({
      title: `Discard the changes from "${session.title}"?`,
      body: `${discardSummary} Its agent workspace is freed for the next task.`,
      confirmLabel: 'Discard changes',
      tone: 'danger'
    })
    if (ok) {
      void runHarnessAction(() =>
        window.nexusAPI.discardHarnessSessionWorkspace(projectId, session.id)
      )
    }
  }

  return (
    <li className="agents-list__row agents-review">
      <div className="agents-review__top">
        <div className="agents-list__text">
          <strong>{session.title}</strong>
          <small>{session.statusNote || 'Finished: accept or discard the changes'}</small>
          <small className="agents-review__diff">
            {!session.workspace ? (
              'No agent workspace'
            ) : diff ? (
              diff.filesChanged === 0 ? (
                'No changes'
              ) : (
                <>
                  {plural(diff.filesChanged, 'file')} changed{' '}
                  <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
                  {diff.mergeReadiness === 'needs_commit' && ` · ${diff.mergeReadinessReason}`}
                </>
              )
            ) : diffError ? (
              "Couldn't read the changes"
            ) : (
              'Reading the changes…'
            )}
          </small>
        </div>
        <div className="agents-review__actions">
          <Button size="sm" variant="ghost" onClick={() => openSessionReview(session.id)}>
            Review…
          </Button>
          {session.workspace && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-expanded={rejecting}
                onClick={() => setRejecting((open) => !open)}
              >
                {rejecting ? 'Cancel rejection' : 'Reject…'}
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void discard()}>
                Discard changes
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !acceptReady}
                title={
                  acceptReady
                    ? `Add these changes to the ${BRAND.name} copy of your project`
                    : diff?.mergeReadinessReason || 'Reading the changes first.'
                }
                onClick={() =>
                  void runHarnessAction(() =>
                    window.nexusAPI.mergeHarnessSessionWorkspace(projectId, session.id)
                  )
                }
              >
                {diff?.mergeReadiness === 'no_changes'
                  ? 'Accept with no changes'
                  : 'Accept changes'}
              </Button>
            </>
          )}
        </div>
      </div>
      {rejecting && (
        <RejectWorkForm
          busy={busy}
          onReject={(reason, disposition) =>
            void runHarnessAction(() =>
              window.nexusAPI.rejectHarnessSessionWorkspace(
                projectId,
                session.id,
                reason,
                disposition
              )
            ).then((rejected) => {
              if (rejected) setRejecting(false)
            })
          }
        />
      )}
    </li>
  )
}
