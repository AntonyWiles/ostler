import { useEffect, useMemo, useState } from 'react'
import { HarnessSession, HarnessTask } from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../project-detail/types'
import { ProvenanceBadge } from '../../components/ProvenanceBadge'
import { LiveTranscriptModal } from './LiveTranscriptModal'
import { DiffPatch, DiffStat, highlightedIndexes } from '../../components/DiffPatch'
import { parseUnifiedDiff } from '@shared/diff/unified-diff'
import { ReportPictures } from './ReportPictures'
import { WalkthroughBar } from './WalkthroughBar'
import { AgentReportModal } from './AgentReportModal'
import { RejectWorkForm } from './RejectWorkForm'
import { ATTACHED_BY_LABEL } from './useWorkItemAttachments'
import { Badge, Button, Dialog, InlineAlert, useConfirm } from '../../ui'
import { Eye, FileDiff, FolderCode, ScrollText, Signpost } from '../../ui/icons'
import { stopAgent } from '../workspace/agents/stop-agent'
import { useTaskReview } from '../workspace/agents/useTaskReview'
import './planning-dialogs.css'
import './AgentsView.css'
import { t } from '@shared/i18n'
import { Trans } from '../../i18n/Trans'
import { formatDateTime, formatRelativeTime } from '@shared/format'

interface SessionReviewModalProps {
  id: string
  session: HarnessSession
  /** The queued task this session worked on, for its completion report. */
  task?: HarnessTask | null
  harnessBusy: boolean
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
  onClose: () => void
  /** Where focus goes on close when the opener has gone with the run (see Dialog). */
  returnFocusTo?: () => HTMLElement | null
}

/**
 * One task's agent run, opened from Review… or Details wherever a task shows
 * its agent: the agent's report, its changes, its transcript and the files in
 * its copy, then the verdicts (simplify pass §3) -- Apply, Send back and
 * Discard once it has finished, Stop while it runs.
 */
export function SessionReviewModal({
  id,
  session: s,
  task,
  harnessBusy,
  openCodeWorkspace,
  runHarnessAction,
  onClose,
  returnFocusTo
}: SessionReviewModalProps) {
  const confirm = useConfirm()
  const { diff, diffError, nothingChanged, apply, discard } = useTaskReview({
    projectId: id,
    session: s,
    runHarnessAction,
    onDone: onClose
  })
  const [diffPanelOpen, setDiffPanelOpen] = useState(false)
  const [showTranscript, setShowTranscript] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  // Walk through (N9.1): the stop shown, or null while the walkthrough is closed.
  const [stopIndex, setStopIndex] = useState<number | null>(null)
  const stops = task?.report?.walkthrough ?? []
  const pictures = task?.report?.pictures ?? []
  const picturesLeftOut = task?.report?.picturesLeftOut ?? []
  const stop = stopIndex === null ? null : (stops[stopIndex] ?? null)
  const parsedPatch = useMemo(() => (diff?.patch ? parseUnifiedDiff(diff.patch) : null), [diff])
  const stopInDiff = useMemo(
    () => Boolean(stop && parsedPatch && highlightedIndexes(parsedPatch, stop).size > 0),
    [stop, parsedPatch]
  )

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

  const runAndClose = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    const succeeded = await runHarnessAction(action)
    if (succeeded) onClose()
  }

  const finished = s.status === 'done'
  const reviewable = finished && Boolean(s.workspace) && !s.workspace?.closed
  const applyLabel = nothingChanged
    ? t('agents:taskReview.closeNothingChanged')
    : t('agents:taskReview.apply')
  const applyConsequence = nothingChanged
    ? t('agents:taskReview.closeNothingChangedHint')
    : t('agents:taskReview.applyHint')

  const footer = (
    <>
      {!finished && (
        <Button
          variant="ghost"
          className="agents-danger-text"
          disabled={harnessBusy}
          onClick={() =>
            void stopAgent({ projectId: id, session: s, confirm, runHarnessAction }).then(
              (stopped) => {
                if (stopped) onClose()
              }
            )
          }
        >
          {t('agents:stopAgent.stop')}
        </Button>
      )}
      <span className="session-review__spacer" />
      <Button variant="ghost" onClick={onClose}>
        {t('agents:sessionReviewModal.close')}
      </Button>
      {reviewable && !nothingChanged && (
        <Button
          variant="secondary"
          disabled={harnessBusy}
          title={t('agents:sessionReviewModal.sendWorkBackReason')}
          onClick={() => setRejectOpen((open) => !open)}
        >
          {rejectOpen ? t('agents:taskReview.cancelSendBack') : t('agents:taskReview.sendBack')}
        </Button>
      )}
      {reviewable && !nothingChanged && (
        <Button variant="danger" disabled={harnessBusy} onClick={() => void discard()}>
          {t('agents:taskReview.discard')}
        </Button>
      )}
      {reviewable && (
        <Button
          variant="primary"
          disabled={harnessBusy || !diff}
          title={applyConsequence}
          onClick={() => void apply()}
        >
          {applyLabel}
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
        returnFocusTo={returnFocusTo}
        title={s.title}
        description={
          s.blocked
            ? t('agents:sessionReviewModal.blockedWaitingAnswer')
            : finished
              ? t('agents:needsYouSection.finished')
              : s.statusNote || t('agents:sessionReviewModal.running')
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
                ? t('agents:sessionReviewModal.agentFinished')
                : s.lastSeenAt
                  ? t('agents:sessionReviewModal.agentLastConnectedAgo', {
                      when: formatRelativeTime(new Date(s.lastSeenAt).getTime())
                    })
                  : t('agents:sessionReviewModal.agentHasNotConnected')}
            </span>
            {s.workspace && diff && (
              <span>
                {t('agents:sessionReviewModal.changes')}{' '}
                <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
              </span>
            )}
            {s.workspace && (
              <details>
                <summary>{t('agents:sessionReviewModal.details')}</summary>
                {t('agents:sessionReviewModal.agentCopy', {
                  worktreePath: s.workspace.worktreePath
                })}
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
                  ? t('agents:sessionReviewModal.watchWhatBuiltAgent')
                  : t('agents:sessionReviewModal.readWhatAgentDid')
              }
              onClick={() => setShowTranscript(true)}
            >
              {s.provenance === 'embedded' && !finished
                ? t('agents:sessionReviewModal.liveTranscript')
                : t('agents:sessionReviewModal.transcript')}
            </Button>
            {s.workspace && !s.workspace.closed && (
              <Button
                variant="secondary"
                size="sm"
                icon={FolderCode}
                disabled={harnessBusy}
                title={t('agents:sessionReviewModal.opensAgentWorkspaceCode')}
                onClick={() =>
                  openCodeWorkspace({ label: s.title, path: s.workspace!.worktreePath })
                }
              >
                {t('agents:sessionReviewModal.openCodeTab')}
              </Button>
            )}
          </div>

          {task?.report && (
            <section className="dialog-section" aria-label={t('agents:sessionReviewModal.report')}>
              <h3 className="dialog-section__title">{t('agents:sessionReviewModal.report')}</h3>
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
                  {t('agents:sessionReviewModal.readFullReport')}
                </Button>
              </div>
            </section>
          )}

          {(pictures.length > 0 || picturesLeftOut.length > 0) && (
            <ReportPictures
              projectId={id}
              sessionId={task?.claimedBy ?? s.id}
              pictures={pictures}
              leftOut={picturesLeftOut}
            />
          )}

          {s.workspace && (
            <section className="dialog-section" aria-label={t('agents:sessionReviewModal.changes')}>
              <div className="session-review__section-head">
                <h3 className="dialog-section__title">{t('agents:sessionReviewModal.changes')}</h3>
                <span className="session-review__spacer" />
                {stops.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Signpost}
                    disabled={harnessBusy || !diff}
                    aria-pressed={stopIndex !== null}
                    onClick={() => {
                      if (stopIndex !== null) {
                        setStopIndex(null)
                        return
                      }
                      setDiffPanelOpen(true)
                      setStopIndex(0)
                    }}
                  >
                    {t('agents:walkthrough.walkThrough', { count: stops.length })}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  icon={FileDiff}
                  disabled={harnessBusy || !diff}
                  onClick={() => {
                    // Hiding the changes ends a walkthrough through them.
                    if (diffPanelOpen) setStopIndex(null)
                    setDiffPanelOpen((open) => !open)
                  }}
                >
                  {!diff
                    ? diffError
                      ? t('agents:needsYouSection.couldntReadChanges')
                      : t('agents:sessionReviewModal.loadingChanges')
                    : diffPanelOpen
                      ? t('agents:sessionReviewModal.hideChanges')
                      : t('agents:sessionReviewModal.viewChanges')}
                </Button>
              </div>
              {diffPanelOpen && diff && (
                <>
                  <p className="dialog-muted">
                    <Trans
                      i18nKey="agents:sessionReviewModal.filesChanged"
                      count={diff.filesChanged}
                      values={{ count: diff.filesChanged }}
                      components={{ strong: <strong /> }}
                    />{' '}
                    <DiffStat insertions={diff.insertions} deletions={diff.deletions} />
                  </p>
                  {diff.files.length > 0 ? (
                    <ul className="session-review__files">
                      {diff.files.map((f) => (
                        <li key={f.path}>
                          <code>{f.path}</code>
                          {f.binary ? (
                            <span>{t('agents:sessionReviewModal.binary')}</span>
                          ) : (
                            <DiffStat insertions={f.insertions} deletions={f.deletions} />
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="dialog-muted">{t('agents:sessionReviewModal.noChangesYet')}</p>
                  )}
                  {diff.patch && <DiffPatch patch={diff.patch} highlight={stop} />}
                  {diff.patch && diff.patchTruncated && (
                    <p className="dialog-muted">
                      {t('agents:sessionReviewModal.showingOnlyStartChanges')}
                    </p>
                  )}
                  {stopIndex !== null && (
                    <WalkthroughBar
                      stops={stops}
                      index={stopIndex}
                      inDiff={stopInDiff}
                      patchTruncated={diff.patchTruncated}
                      onIndex={setStopIndex}
                      onClose={() => setStopIndex(null)}
                    />
                  )}
                </>
              )}
            </section>
          )}

          {s.attachmentsGiven && s.attachmentsGiven.length > 0 && (
            <section
              className="dialog-section"
              aria-label={t('agents:sessionReviewModal.attachmentsGiven')}
            >
              <h3 className="dialog-section__title">
                {t('agents:sessionReviewModal.attachmentsGiven')}
              </h3>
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
                        {current === null
                          ? t('agents:sessionReviewModal.attachedRevisionDeleted', {
                              revision: entry.revision,
                              by: ATTACHED_BY_LABEL[entry.attachedBy]
                            })
                          : t('agents:sessionReviewModal.attachedRevision', {
                              revision: entry.revision,
                              by: ATTACHED_BY_LABEL[entry.attachedBy]
                            })}
                      </span>
                      {typeof current === 'number' && current > entry.revision && (
                        <Badge tone="warning">
                          {t('agents:sessionReviewModal.changedSinceNowR', { current })}
                        </Badge>
                      )}
                      {s.provenance === 'external' && (
                        <span
                          className="dialog-muted"
                          title={fetches
                            .map(
                              (fetch) =>
                                `${formatDateTime(new Date(fetch.fetchedAt), { dateStyle: 'short', timeStyle: 'medium' })} (${fetch.form})`
                            )
                            .join('\n')}
                        >
                          {fetches.length === 0
                            ? t('agents:sessionReviewModal.notFetched')
                            : t('agents:sessionReviewModal.fetchedTimes', {
                                count: fetches.length,
                                when: formatRelativeTime(
                                  new Date(fetches[fetches.length - 1].fetchedAt).getTime()
                                )
                              })}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {reviewable && (
            <section
              className="dialog-section"
              aria-label={t('agents:sessionReviewModal.whatEachChoiceDoes')}
            >
              <h3 className="dialog-section__title">
                {t('agents:sessionReviewModal.whatEachChoiceDoes')}
              </h3>
              <dl className="session-review__choices">
                <div>
                  <dt>{applyLabel}</dt>
                  <dd>{applyConsequence}</dd>
                </div>
                {!nothingChanged && (
                  <div>
                    <dt>{t('agents:taskReview.sendBack')}</dt>
                    <dd>{t('agents:sessionReviewModal.sendWorkBackReason')}</dd>
                  </div>
                )}
                {!nothingChanged && (
                  <div>
                    <dt>{t('agents:taskReview.discard')}</dt>
                    <dd>{t('agents:taskReview.discardBody')}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {rejectOpen && (
            <RejectWorkForm
              projectId={id}
              busy={harnessBusy}
              initialChoice={{ model: task?.model ?? '', effort: task?.effort ?? '' }}
              onReject={(reason, disposition, runAgainWith) =>
                void runAndClose(() =>
                  window.nexusAPI.sendBackHarnessTaskWork(
                    id,
                    s.id,
                    reason,
                    disposition,
                    runAgainWith
                  )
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
