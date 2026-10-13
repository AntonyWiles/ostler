import { useState } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import { diffLineClass, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Checkbox, Dialog, TextField, useConfirm } from '../../ui'
import { runCanRunAgain, sessionRunState } from '@shared/agent-run-state'
import { useAgentModelSettings } from '../../hooks/planning/useAgentModelSettings'
import { runModelLine } from './RunModelPicker'
import { AgentRunBadge } from './AgentRunBadge'
import { Copy } from '../../ui/icons'
import { AgentReportModal } from './AgentReportModal'
import { RejectWorkForm } from './RejectWorkForm'
import { TaskDrawerSection } from './TaskDrawerSection'
import { SendGuidanceButton } from './SendGuidance'
import { t } from '@shared/i18n'
import { Trans } from '../../i18n/Trans'

/**
 * Everything about agents working this task, in one collapsible section the
 * drawer shows only while agents are on: the agent's report, handing it to a
 * connected agent, "Auto-continue", and reviewing a run's changes (accept,
 * discard, reject).
 */
export function TaskAgentRunSection({
  ws,
  item
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
}) {
  const confirm = useConfirm()
  const [reportOpen, setReportOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState<'reject' | 'runAgain' | null>(null)
  const modelSettings = useAgentModelSettings(ws.projectId)
  const [commitMessage, setCommitMessage] = useState<string | null>(null)
  const session = ws.selectedHarnessSession
  const task = ws.selectedHarnessTask
  const diff = ws.sessionDiff
  const waitingForAgent =
    item.linkedHarnessTaskId !== null &&
    (ws.harnessState?.taskQueue.some(
      (queued) =>
        queued.id === item.linkedHarnessTaskId &&
        queued.status === 'pending' &&
        !queued.reservedBy &&
        !queued.claimedBy
    ) ??
      false)

  // The run's state in the shared words; while it waits in review, what
  // review still needs follows it.
  const runState =
    session?.workspace && ws.harnessState ? sessionRunState(session, ws.harnessState) : null
  const reviewDetail =
    runState !== 'inReview'
      ? undefined
      : diff?.mergeReadiness === 'ready'
        ? t('agents:taskAgentRunSection.readyAccept')
        : diff?.mergeReadiness === 'needs_commit'
          ? t('agents:taskAgentRunSection.needsCommit')
          : diff?.mergeReadiness === 'no_changes'
            ? t('agents:taskAgentRunSection.noCodeChanges')
            : t('agents:taskAgentRunSection.checkingChanges')

  return (
    <TaskDrawerSection
      title={t('agents:taskAgentRunSection.agentRun')}
      collapsible
      defaultOpen={Boolean(session?.workspace || task?.report)}
      actions={runState ? <AgentRunBadge state={runState} detail={reviewDetail} /> : undefined}
      className="task-agent-run"
    >
      <Checkbox
        label={t('agents:taskAgentRunSection.autoContinue')}
        hint={t('agents:taskAgentRunSection.onceQueueSameAgent')}
        checked={ws.editAutoQueue}
        disabled={item.linkedHarnessTaskId !== null}
        onChange={(event) => ws.setEditAutoQueue(event.target.checked)}
      />

      {task?.report && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>{t('agents:taskAgentRunSection.agentReport')}</strong>
            <p className="task-drawer__muted">{t('agents:taskAgentRunSection.whatAgentSaidDid')}</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setReportOpen(true)}>
            {t('agents:taskAgentRunSection.viewReport')}
          </Button>
        </div>
      )}

      {session && session.status !== 'done' && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>{t('agents:taskAgentRunSection.messageAgent')}</strong>
            <p className="task-drawer__muted">{t('agents:taskAgentRunSection.messageAgentHint')}</p>
          </div>
          <SendGuidanceButton projectId={ws.projectId} session={session} runTitle={item.title} />
        </div>
      )}

      {task && runModelLine(task, session, modelSettings) && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>{runModelLine(task, session, modelSettings)}</strong>
            {waitingForAgent && (
              <p className="task-drawer__muted">{t('agents:runModel.chooseModelHint')}</p>
            )}
          </div>
          {waitingForAgent && (
            <Button
              size="sm"
              variant="secondary"
              disabled={ws.busy}
              onClick={() => ws.setRunModelTarget({ kind: 'change', task })}
            >
              {t('agents:runModel.change')}
            </Button>
          )}
        </div>
      )}

      {waitingForAgent && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>{t('agents:taskAgentRunSection.handConnectedAgent')}</strong>
            <p className="task-drawer__muted">
              {t('agents:taskAgentRunSection.copiesTaskConnectionDetails')}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            icon={Copy}
            onClick={() => void ws.copyAgentHandoff(item)}
          >
            {ws.handoffCopiedId === item.id
              ? t('agents:taskAgentRunSection.copied')
              : t('agents:taskAgentRunSection.copyPrompt')}
          </Button>
        </div>
      )}

      {session?.workspace && (
        <div
          className="task-agent-run__changes"
          aria-label={t('agents:taskAgentRunSection.agentChanges')}
        >
          <p className="task-drawer__muted">
            {session.status === 'done'
              ? t('agents:taskAgentRunSection.lookOverChangesThen')
              : t('agents:taskAgentRunSection.previewRefreshesWhileAgent')}
          </p>
          {ws.sessionDiffLoading && !diff ? (
            <p className="task-drawer__muted">{t('agents:taskAgentRunSection.loadingChanges')}</p>
          ) : diff ? (
            <>
              <div className="task-agent-run__summary">
                <strong>{t('common:count.file', { count: diff.filesChanged })}</strong>
                <span className="is-added">+{diff.insertions}</span>
                <span className="is-removed">-{diff.deletions}</span>
                <details>
                  <summary>{t('agents:taskAgentRunSection.details')}</summary>
                  <code>
                    {diff.branchName} → {diff.baseBranch}
                  </code>
                </details>
              </div>
              {diff.patch ? (
                <pre
                  className="task-agent-run__patch"
                  aria-label={t('agents:taskAgentRunSection.changedCodePreview')}
                >
                  <code>
                    {diff.patch.split('\n').map((line, index) => (
                      <span className={`is-${diffLineClass(line)}`} key={`${index}-${line}`}>
                        {line || ' '}
                        {'\n'}
                      </span>
                    ))}
                  </code>
                </pre>
              ) : (
                <p className="task-drawer__muted">
                  {t('agents:taskAgentRunSection.agentHasntChangedAnything')}
                </p>
              )}
              {diff.mergeReadiness !== 'ready' && (
                <p className="task-drawer__muted">{diff.mergeReadinessReason}</p>
              )}
              {diff.uncommittedFiles.length > 0 && (
                <p className="task-drawer__muted">
                  {t('agents:taskAgentRunSection.uncommittedFiles', {
                    join: diff.uncommittedFiles.join(', ')
                  })}
                </p>
              )}
              {diff.patchTruncated && (
                <p className="task-drawer__muted">
                  {t('agents:taskAgentRunSection.previewShowsFirst200')}
                </p>
              )}
            </>
          ) : null}
          <div className="task-drawer__row-actions">
            {session.status === 'done' && (
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy}
                title={t('agents:taskAgentRunSection.sendWorkBackReason')}
                onClick={() => setRejectOpen((open) => (open === 'reject' ? null : 'reject'))}
              >
                {rejectOpen === 'reject'
                  ? t('agents:taskAgentRunSection.cancelRejection')
                  : t('agents:taskAgentRunSection.reject')}
              </Button>
            )}
            {runCanRunAgain(session, task ?? undefined) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={ws.busy}
                title={t('agents:runModel.runAgainWithHint')}
                aria-expanded={rejectOpen === 'runAgain'}
                onClick={() => setRejectOpen((open) => (open === 'runAgain' ? null : 'runAgain'))}
              >
                {t('agents:runModel.runAgainWith')}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={ws.busy}
              title={
                diff && diff.filesChanged > 0
                  ? t('agents:taskAgentRunSection.changedFilesWillPermanently', {
                      count: diff.filesChanged
                    })
                  : t('agents:taskAgentRunSection.throwsTheseChangesAway')
              }
              onClick={async () => {
                const changed = diff?.filesChanged ?? 0
                const ok = await confirm({
                  title: t('agents:taskAgentRunSection.discardChanges2', { itemTitle: item.title }),
                  body:
                    changed > 0
                      ? t('agents:taskAgentRunSection.changedFilesWillPermanently', {
                          count: changed
                        })
                      : t('agents:taskAgentRunSection.throwsTheseChangesAway'),
                  confirmLabel: t('agents:taskAgentRunSection.discardChanges'),
                  tone: 'danger'
                })
                if (ok) void ws.discardSelectedSession()
              }}
            >
              {t('agents:taskAgentRunSection.discardChanges')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              // "No changes to merge" used to be a disabled dead end: merge was
              // impossible and discard releases the task back to pending, so
              // anything depending on this item could never be approved.
              // Accepting an empty workspace is the way out -- nothing is
              // merged, the task stays complete.
              disabled={ws.busy}
              title={
                diff?.mergeReadiness === 'no_changes'
                  ? t('agents:taskAgentRunSection.closeAgentRunFinished')
                  : t('agents:taskAgentRunSection.acceptTheseChangesInto')
              }
              onClick={() => {
                if (diff?.mergeReadiness === 'needs_commit') {
                  setCommitMessage(
                    t('agents:taskAgentRunSection.completeAgentSession', {
                      sessionTitle: session.title
                    })
                  )
                } else {
                  void ws.mergeSelectedSession()
                }
              }}
            >
              {diff?.mergeReadiness === 'no_changes'
                ? t('agents:taskAgentRunSection.acceptNoChanges')
                : t('agents:taskAgentRunSection.acceptChanges')}
            </Button>
          </div>
          {rejectOpen && (
            <RejectWorkForm
              key={rejectOpen}
              projectId={ws.projectId}
              busy={ws.busy}
              runAgain={rejectOpen === 'runAgain'}
              initialChoice={{ model: task?.model ?? '', effort: task?.effort ?? '' }}
              onReject={(reason, disposition, runAgainWith) => {
                setRejectOpen(null)
                void ws.rejectSelectedSession(reason, disposition, runAgainWith)
              }}
            />
          )}
        </div>
      )}

      {reportOpen && task && <AgentReportModal task={task} onClose={() => setReportOpen(false)} />}
      <Dialog
        open={commitMessage !== null && Boolean(session?.workspace)}
        onClose={() => setCommitMessage(null)}
        canDismiss={!ws.busy}
        size="sm"
        title={t('agents:taskAgentRunSection.acceptChanges')}
        description={t('agents:taskAgentRunSection.commitsEveryCurrentChange')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCommitMessage(null)}>
              {t('agents:taskAgentRunSection.cancel')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="task-commit-form"
              disabled={ws.busy || !commitMessage?.trim()}
            >
              {t('agents:taskAgentRunSection.continue')}
            </Button>
          </>
        }
      >
        <form
          id="task-commit-form"
          onSubmit={async (event) => {
            event.preventDefault()
            event.stopPropagation()
            if (!commitMessage?.trim()) return
            const committed = await ws.commitSelectedSession(commitMessage.trim())
            if (!committed) return
            setCommitMessage(null)
            void ws.mergeSelectedSession()
          }}
        >
          <TextField
            label={t('agents:taskAgentRunSection.describeChange')}
            data-autofocus
            required
            value={commitMessage ?? ''}
            onChange={(event) => setCommitMessage(event.target.value)}
          />
          {session?.workspace && (
            <details className="task-drawer__details">
              <summary>{t('agents:taskAgentRunSection.details')}</summary>
              <Trans
                i18nKey="agents:sessionReviewModal.branchName"
                values={{ branch: session.workspace.branchName }}
                components={{ code: <code /> }}
              />
            </details>
          )}
        </form>
      </Dialog>
    </TaskDrawerSection>
  )
}
