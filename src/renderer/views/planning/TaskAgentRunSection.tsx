import { useState } from 'react'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type { PlanningWorkItem } from '@shared/nexus-api'
import { diffLineClass, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Badge, Button, Checkbox, Dialog, TextField, useConfirm, type BadgeTone } from '../../ui'
import { Copy } from '../../ui/icons'
import { AgentReportModal } from './AgentReportModal'
import { RejectWorkForm } from './RejectWorkForm'
import { TaskDrawerSection } from './TaskDrawerSection'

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
  const [rejectOpen, setRejectOpen] = useState(false)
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

  const state: { label: string; tone: BadgeTone } | null = !session?.workspace
    ? null
    : session.status !== 'done'
      ? { label: 'Live', tone: 'info' }
      : diff?.mergeReadiness === 'ready'
        ? { label: 'Ready to accept', tone: 'success' }
        : diff?.mergeReadiness === 'needs_commit'
          ? { label: 'Needs commit', tone: 'warning' }
          : diff?.mergeReadiness === 'no_changes'
            ? { label: 'No code changes', tone: 'neutral' }
            : { label: 'Checking changes', tone: 'neutral' }

  return (
    <TaskDrawerSection
      title="Agent run"
      collapsible
      defaultOpen={Boolean(session?.workspace || task?.report)}
      actions={state ? <Badge tone={state.tone}>{state.label}</Badge> : undefined}
      className="task-agent-run"
    >
      <Checkbox
        label="Auto-continue"
        hint="Once you queue it, the same agent may carry on with the next task."
        checked={ws.editAutoQueue}
        disabled={item.linkedHarnessTaskId !== null}
        onChange={(event) => ws.setEditAutoQueue(event.target.checked)}
      />

      {task?.report && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>Agent report</strong>
            <p className="task-drawer__muted">What the agent said it did for this task.</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setReportOpen(true)}>
            View report…
          </Button>
        </div>
      )}

      {waitingForAgent && (
        <div className="task-drawer__panel task-drawer__panel--row">
          <div>
            <strong>Hand to a connected agent</strong>
            <p className="task-drawer__muted">
              Copies the task and the connection details as one instruction to paste into your
              agent.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            icon={Copy}
            onClick={() => void ws.copyAgentHandoff(item)}
          >
            {ws.handoffCopiedId === item.id ? 'Copied' : 'Copy prompt'}
          </Button>
        </div>
      )}

      {session?.workspace && (
        <div className="task-agent-run__changes" aria-label="Agent changes">
          <p className="task-drawer__muted">
            {session.status === 'done'
              ? 'Look over the changes, then accept or discard them.'
              : 'This preview refreshes while the agent works.'}
          </p>
          {ws.sessionDiffLoading && !diff ? (
            <p className="task-drawer__muted">Loading the changes…</p>
          ) : diff ? (
            <>
              <div className="task-agent-run__summary">
                <strong>{plural(diff.filesChanged, 'file')}</strong>
                <span className="is-added">+{diff.insertions}</span>
                <span className="is-removed">-{diff.deletions}</span>
                <details>
                  <summary>Details</summary>
                  <code>
                    {diff.branchName} → {diff.baseBranch}
                  </code>
                </details>
              </div>
              {diff.patch ? (
                <pre className="task-agent-run__patch" aria-label="Changed code preview">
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
                <p className="task-drawer__muted">The agent hasn't changed anything yet.</p>
              )}
              {diff.mergeReadiness !== 'ready' && (
                <p className="task-drawer__muted">{diff.mergeReadinessReason}</p>
              )}
              {diff.uncommittedFiles.length > 0 && (
                <p className="task-drawer__muted">
                  Uncommitted files: {diff.uncommittedFiles.join(', ')}
                </p>
              )}
              {diff.patchTruncated && (
                <p className="task-drawer__muted">The preview shows the first 200 KB of changes.</p>
              )}
            </>
          ) : null}
          <div className="task-drawer__row-actions">
            {session.status === 'done' && (
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy}
                title="Send this work back with a reason, and say what should happen to the task next."
                onClick={() => setRejectOpen((open) => !open)}
              >
                {rejectOpen ? 'Cancel rejection' : 'Reject…'}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={ws.busy}
              title={
                diff && diff.filesChanged > 0
                  ? `${plural(diff.filesChanged, 'changed file')} will be permanently discarded and the task goes back to the queue.`
                  : 'Throws these changes away and puts the task back in the queue.'
              }
              onClick={async () => {
                const changed = diff?.filesChanged ?? 0
                const ok = await confirm({
                  title: `Discard the changes for "${item.title}"?`,
                  body:
                    changed > 0
                      ? `${plural(changed, 'changed file')} will be permanently discarded and the task goes back to the queue.`
                      : 'Throws these changes away and puts the task back in the queue.',
                  confirmLabel: 'Discard changes',
                  tone: 'danger'
                })
                if (ok) void ws.discardSelectedSession()
              }}
            >
              Discard changes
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
                  ? 'Close this agent run as finished with no code changes. Nothing is added; its task stays complete so tasks that depend on it can go ahead.'
                  : `Accept these changes into the ${BRAND.name} copy of your project.`
              }
              onClick={() => {
                if (diff?.mergeReadiness === 'needs_commit') {
                  setCommitMessage(`Complete agent session: ${session.title}`)
                } else {
                  void ws.mergeSelectedSession()
                }
              }}
            >
              {diff?.mergeReadiness === 'no_changes' ? 'Accept with no changes' : 'Accept changes'}
            </Button>
          </div>
          {rejectOpen && (
            <RejectWorkForm
              busy={ws.busy}
              onReject={(reason, disposition) => {
                setRejectOpen(false)
                void ws.rejectSelectedSession(reason, disposition)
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
        title="Accept changes"
        description={`${BRAND.name} commits every current change in this agent workspace only. Your folder is not changed.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCommitMessage(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="task-commit-form"
              disabled={ws.busy || !commitMessage?.trim()}
            >
              Continue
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
            label="Describe this change"
            data-autofocus
            required
            value={commitMessage ?? ''}
            onChange={(event) => setCommitMessage(event.target.value)}
          />
          {session?.workspace && (
            <details className="task-drawer__details">
              <summary>Details</summary>
              Branch <code>{session.workspace.branchName}</code>
            </details>
          )}
        </form>
      </Dialog>
    </TaskDrawerSection>
  )
}
