import { useEffect, useState, type ReactNode } from 'react'
import type { HarnessSession, HarnessSessionDiff, HarnessTask } from '@shared/nexus-api'
import { runCanRunAgain, sessionOwnsTask } from '@shared/agent-run-state'
import { DiffStat } from '../../../components/DiffPatch'
import { Button, useConfirm } from '../../../ui'
import { RejectWorkForm } from '../../planning/RejectWorkForm'
import { t } from '@shared/i18n'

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
  tasks = [],
  busy,
  runHarnessAction,
  openSessionReview
}: {
  projectId: string
  /** The inline question panel, or null when no agent is asking. */
  questions: ReactNode
  reviewSessions: HarnessSession[]
  /** The project's queued tasks, to find each run's task. */
  tasks?: HarnessTask[]
  busy: boolean
  runHarnessAction: RunAction
  openSessionReview: (sessionId: string) => void
}) {
  const nothing = !questions && reviewSessions.length === 0
  return (
    <section className="agents-section agents-needs-you" aria-labelledby="agents-needs-you">
      <header className="agents-section__header">
        <h3 id="agents-needs-you">{t('agents:needsYouSection.needs')}</h3>
        {reviewSessions.length > 0 && (
          <span className="agents-section__meta">
            {t('agents:needsYouSection.runsWaitingReview', { count: reviewSessions.length })}
          </span>
        )}
      </header>
      {nothing && (
        <p className="agents-muted">{t('agents:needsYouSection.nothingNeedsRightNow')}</p>
      )}
      {questions}
      {reviewSessions.length > 0 && (
        <ul className="agents-list" aria-label={t('agents:needsYouSection.runsWaitingReview2')}>
          {reviewSessions.map((session) => (
            <ReviewRow
              key={session.id}
              projectId={projectId}
              session={session}
              task={tasks.find((task) => sessionOwnsTask(session, task))}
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
  task,
  busy,
  runHarnessAction,
  openSessionReview
}: {
  projectId: string
  session: HarnessSession
  task: HarnessTask | undefined
  busy: boolean
  runHarnessAction: RunAction
  openSessionReview: (sessionId: string) => void
}) {
  const confirm = useConfirm()
  const [diff, setDiff] = useState<HarnessSessionDiff | null>(null)
  const [diffError, setDiffError] = useState(false)
  const [rejecting, setRejecting] = useState<'reject' | 'runAgain' | null>(null)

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
      ? t('agents:needsYouSection.agentMadeNoChanges')
      : t('agents:needsYouSection.changedFilesWillPermanently', { count: diff.filesChanged })
    : t('agents:needsYouSection.lookChangesBeforeDiscard')

  const discard = async () => {
    const ok = await confirm({
      title: t('agents:needsYouSection.discardChanges2', { sessionTitle: session.title }),
      body: t('agents:needsYouSection.agentWorkspaceFreedNext', { discardSummary }),
      confirmLabel: t('agents:needsYouSection.discardChanges'),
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
          <small>
            {session.statusNote || t('agents:needsYouSection.finishedAcceptDiscardChanges')}
          </small>
          <small className="agents-review__diff">
            {!session.workspace ? (
              t('agents:needsYouSection.noAgentWorkspace')
            ) : diff ? (
              diff.filesChanged === 0 ? (
                t('agents:needsYouSection.noChanges')
              ) : (
                <>
                  {t('agents:needsYouSection.filesChanged', { count: diff.filesChanged })}{' '}
                  <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
                  {diff.mergeReadiness === 'needs_commit' && ` · ${diff.mergeReadinessReason}`}
                </>
              )
            ) : diffError ? (
              t('agents:needsYouSection.couldntReadChanges')
            ) : (
              t('agents:needsYouSection.readingChanges')
            )}
          </small>
        </div>
        <div className="agents-review__actions">
          <Button size="sm" variant="ghost" onClick={() => openSessionReview(session.id)}>
            {t('agents:needsYouSection.review')}
          </Button>
          {session.workspace && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-expanded={rejecting === 'reject'}
                onClick={() => setRejecting((open) => (open === 'reject' ? null : 'reject'))}
              >
                {rejecting === 'reject'
                  ? t('agents:needsYouSection.cancelRejection')
                  : t('agents:needsYouSection.reject')}
              </Button>
              {runCanRunAgain(session, task) && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  aria-expanded={rejecting === 'runAgain'}
                  title={t('agents:runModel.runAgainWithHint')}
                  onClick={() => setRejecting((open) => (open === 'runAgain' ? null : 'runAgain'))}
                >
                  {t('agents:runModel.runAgainWith')}
                </Button>
              )}
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void discard()}>
                {t('agents:needsYouSection.discardChanges')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !acceptReady}
                title={
                  acceptReady
                    ? t('agents:needsYouSection.addTheseChangesCopy')
                    : diff?.mergeReadinessReason || t('agents:needsYouSection.readingChangesFirst')
                }
                onClick={() =>
                  void runHarnessAction(() =>
                    window.nexusAPI.mergeHarnessSessionWorkspace(projectId, session.id)
                  )
                }
              >
                {diff?.mergeReadiness === 'no_changes'
                  ? t('agents:needsYouSection.acceptNoChanges')
                  : t('agents:needsYouSection.acceptChanges')}
              </Button>
            </>
          )}
        </div>
      </div>
      {rejecting && (
        <RejectWorkForm
          key={rejecting}
          projectId={projectId}
          busy={busy}
          runAgain={rejecting === 'runAgain'}
          initialChoice={{ model: task?.model ?? '', effort: task?.effort ?? '' }}
          onReject={(reason, disposition, runAgainWith) =>
            void runHarnessAction(() =>
              window.nexusAPI.rejectHarnessSessionWorkspace(
                projectId,
                session.id,
                reason,
                disposition,
                runAgainWith
              )
            ).then((rejected) => {
              if (rejected) setRejecting(null)
            })
          }
        />
      )}
    </li>
  )
}
