import { useEffect, useState } from 'react'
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
import { sessionEmergencyEntries } from '../workspace/agents/session-emergency'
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
        error instanceof Error
          ? error.message
          : t('agents:sessionReviewModal.couldntLoadChangesTry')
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
        setHarnessError(result.error || t('agents:sessionReviewModal.couldntCompareDefaultBranch'))
        return
      }
      setBranchComparison(result.value)
    } catch (error) {
      setHarnessError(
        error instanceof Error
          ? error.message
          : t('agents:sessionReviewModal.couldntCompareDefaultBranch')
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
      ? t('agents:sessionReviewModal.agentMadeNoChanges')
      : t('agents:sessionReviewModal.changedFilesWillPermanently', { count: diff.filesChanged })
    : t('agents:sessionReviewModal.lookChangesBeforeDiscard')

  const runAndClose = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    const succeeded = await runHarnessAction(action)
    if (succeeded) onClose()
  }

  const finished = s.status === 'done'
  const acceptReady = diff?.mergeReadiness === 'ready' || diff?.mergeReadiness === 'no_changes'
  const acceptLabel =
    diff?.mergeReadiness === 'needs_commit'
      ? t('agents:sessionReviewModal.commitChangesFirst')
      : diff?.mergeReadiness === 'no_changes'
        ? t('agents:sessionReviewModal.acceptNoChanges')
        : t('agents:sessionReviewModal.acceptChanges')
  const acceptConsequence =
    diff?.mergeReadiness === 'ready'
      ? t('agents:sessionReviewModal.addTheseChangesCopy')
      : diff?.mergeReadinessReason || t('agents:sessionReviewModal.viewChangesBeforeAccept')

  const discard = async () => {
    const ok = await confirm({
      title: t('agents:sessionReviewModal.discardChanges2', { sTitle: s.title }),
      body: t('agents:sessionReviewModal.agentWorkspaceFreedNext', { discardSummary }),
      confirmLabel: t('agents:sessionReviewModal.discardChanges'),
      tone: 'danger'
    })
    if (ok) void runAndClose(() => window.nexusAPI.discardHarnessSessionWorkspace(id, s.id))
  }

  const resolveConflicts = () =>
    runHarnessAction(async () => {
      const result = await window.nexusAPI.prepareHarnessMergeReview(id, s.id)
      if (result.ok) {
        openCodeWorkspace({
          label: t('agents:sessionReviewModal.resolveConflicts2', { sTitle: s.title }),
          path: result.value.worktreePath
        })
        setHarnessError(
          result.value.conflictFiles.length
            ? t('agents:sessionReviewModal.openedConflictsResolve', {
                files: result.value.conflictFiles.join(', ')
              })
            : t('agents:sessionReviewModal.openedCopyResolveConflicts')
        )
      }
      return result
    })

  // Running sessions: stopping and force-ending are the emergency actions.
  const emergency: MenuEntry[] = finished
    ? []
    : sessionEmergencyEntries({
        projectId: id,
        session: s,
        confirm,
        runHarnessAction,
        busy: harnessBusy,
        afterForceEnd: onClose
      })

  const footer = (
    <>
      {emergency.length > 0 && (
        <Menu
          label={t('agents:sessionReviewModal.emergencyActions')}
          items={emergency}
          placement="top-start"
          renderTrigger={(trigger) => (
            <Button {...trigger} variant="ghost" className="agents-danger-text">
              {t('agents:sessionReviewModal.emergency')}
            </Button>
          )}
        />
      )}
      <span className="session-review__spacer" />
      <Button variant="ghost" onClick={onClose}>
        {t('agents:sessionReviewModal.close')}
      </Button>
      {s.workspace && finished && (
        <Button
          variant="secondary"
          disabled={harnessBusy}
          title={t('agents:sessionReviewModal.sendWorkBackReason')}
          onClick={() => setRejectOpen((open) => !open)}
        >
          {rejectOpen
            ? t('agents:sessionReviewModal.cancelRejection')
            : t('agents:sessionReviewModal.reject2')}
        </Button>
      )}
      {s.workspace && (
        <Button
          variant="danger"
          disabled={harnessBusy}
          title={t('agents:sessionReviewModal.throwTheseChangesAway', { discardSummary })}
          onClick={() => void discard()}
        >
          {t('agents:sessionReviewModal.discardChanges')}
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
            ? t('agents:sessionReviewModal.blockedWaitingAnswer')
            : finished
              ? t('agents:sessionReviewModal.finishedAcceptDiscardChanges')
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
                {t('agents:sessionReviewModal.agentWorkspace', {
                  slotId: s.workspace.slotId,
                  branchName: s.workspace.branchName,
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
            {s.workspace && !finished && (
              <Button
                variant="secondary"
                size="sm"
                icon={FolderCode}
                disabled={harnessBusy}
                title={t('agents:sessionReviewModal.opensAgentWorkspaceCode')}
                onClick={() =>
                  openCodeWorkspace({
                    label: `${s.title} (${s.workspace!.slotId})`,
                    path: s.workspace!.worktreePath
                  })
                }
              >
                {t('agents:sessionReviewModal.openCodeTab')}
              </Button>
            )}
            {s.workspace && finished && (
              <Button
                variant="secondary"
                size="sm"
                disabled={harnessBusy}
                title={t('agents:sessionReviewModal.opensSeparateCopyCode')}
                onClick={() => void resolveConflicts()}
              >
                {t('agents:sessionReviewModal.resolveConflicts')}
              </Button>
            )}
            {s.workspace && finished && (
              <Button
                variant="secondary"
                size="sm"
                disabled={harnessBusy || branchComparisonLoading}
                title={t('agents:sessionReviewModal.readOnlyComparesAgents')}
                onClick={() => void toggleBranchComparison()}
              >
                {branchComparisonLoading
                  ? t('agents:sessionReviewModal.comparing')
                  : branchComparison
                    ? t('agents:sessionReviewModal.hideComparison')
                    : t('agents:sessionReviewModal.compareDefaultBranch')}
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

          {s.workspace && (
            <section className="dialog-section" aria-label={t('agents:sessionReviewModal.changes')}>
              <div className="session-review__section-head">
                <h3 className="dialog-section__title">{t('agents:sessionReviewModal.changes')}</h3>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={FileDiff}
                  disabled={harnessBusy || diffLoading}
                  onClick={() => void toggleDiff()}
                >
                  {diffLoading
                    ? t('agents:sessionReviewModal.loadingChanges')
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
                  {diff.patch && <DiffPatch patch={diff.patch} />}
                  {diff.patch && diff.patchTruncated && (
                    <p className="dialog-muted">
                      {t('agents:sessionReviewModal.showingOnlyStartChanges')}
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {branchComparison && (
            <section
              className="dialog-section"
              aria-label={t('agents:sessionReviewModal.comparedDefaultBranch')}
            >
              {branchComparison.available ? (
                <>
                  <p className="dialog-muted">
                    <Trans
                      i18nKey={
                        branchComparison.usedRemoteFetch
                          ? 'agents:sessionReviewModal.aheadBehindFetched'
                          : 'agents:sessionReviewModal.aheadBehind'
                      }
                      values={{
                        ahead: branchComparison.ahead,
                        behind: branchComparison.behind,
                        branch: branchComparison.defaultBranch
                      }}
                      components={{
                        add: <span className="diff-stat__add" />,
                        remove: <span className="diff-stat__remove" />,
                        strong: <strong />
                      }}
                    />
                  </p>
                  <details>
                    <summary>{t('agents:sessionReviewModal.details')}</summary>
                    <Trans
                      i18nKey="agents:sessionReviewModal.branchName"
                      values={{ branch: branchComparison.sessionBranch }}
                      components={{ code: <code /> }}
                    />
                  </details>
                  {branchComparison.message && (
                    <p className="dialog-muted">{branchComparison.message}</p>
                  )}
                  <p className="dialog-muted">
                    {t('agents:sessionReviewModal.copyTheseRunYourself')}
                  </p>
                  {(
                    [
                      ['fetchCommand', t('agents:sessionReviewModal.fetchBranch')],
                      ['diffCommand', t('agents:sessionReviewModal.diffCommand')],
                      ['prCommand', t('agents:sessionReviewModal.pullRequestCommand')]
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
                          {copiedCommand === command
                            ? t('agents:sessionReviewModal.copied')
                            : t('agents:sessionReviewModal.copy')}
                        </Button>
                      </div>
                    )
                  })}
                </>
              ) : (
                <p className="dialog-muted">
                  {branchComparison.message ||
                    t('agents:sessionReviewModal.couldntCompareDefaultBranch2')}
                </p>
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

          {s.workspace && (
            <section
              className="dialog-section"
              aria-label={t('agents:sessionReviewModal.whatEachChoiceDoes')}
            >
              <h3 className="dialog-section__title">
                {t('agents:sessionReviewModal.whatEachChoiceDoes')}
              </h3>
              <dl className="session-review__choices">
                <div>
                  <dt>{acceptLabel}</dt>
                  <dd>{acceptConsequence}.</dd>
                </div>
                <div>
                  <dt>{t('agents:sessionReviewModal.discardChanges')}</dt>
                  <dd>
                    {t('agents:sessionReviewModal.agentWorkspaceFreedNext', { discardSummary })}
                  </dd>
                </div>
                {finished && (
                  <div>
                    <dt>{t('agents:sessionReviewModal.reject')}</dt>
                    <dd>{t('agents:sessionReviewModal.sendWorkBackReason')}</dd>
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
                  window.nexusAPI.rejectHarnessSessionWorkspace(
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
