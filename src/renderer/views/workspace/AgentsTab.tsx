import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { HarnessTask, PlanningPriority } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { isHarnessPort } from '@shared/harness-url'
import { ExecutionQueueSection } from './ExecutionQueueSection'
import { WorkspaceBoundarySection } from './WorkspaceBoundarySection'
import { SessionReviewModal } from './SessionReviewModal'
import { useWorkspaceComparison } from '../../hooks/useWorkspaceComparison'
import '../ProjectDetailView.css'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useConfirm } from '../../ui'

interface TaskQueueDialogProps {
  projectId: string
  ws: PlanningWorkspace
  onClose: () => void
}

export function TaskQueueDialog({ projectId, ws, onClose }: TaskQueueDialogProps) {
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The prompt carries the session's token, so main builds it and copies it;
  // this holds only the masked preview and which session it belongs to.
  const [sessionPrompt, setSessionPrompt] = useState<{
    sessionId: string
    preview: string
  } | null>(null)
  const [promptCopied, setPromptCopied] = useState(false)
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null)
  const navigate = useNavigate()
  const boundary = useWorkspaceComparison(projectId)
  const harnessState = ws.harnessState
  const reviewSessions = harnessState?.reviewSessions ?? []
  // Derived once in the planning workspace so the board and this dialog cannot
  // disagree about what is runnable or whether a slot is free.
  const runnableTasks = ws.runnableHarnessTasks
  const workspaceCapacity = ws.queueSummary.capacity
  const workspaceSlotsFull = ws.workspaceSlotsFull

  useEffect(() => {
    // Only on open -- the section carries its own refresh control.
    void boundary.refreshWorkspaceComparison()
  }, [projectId])

  const refresh = async () => {
    await ws.loadPlanning()
  }

  const runHarnessAction = async (
    action: () => Promise<{ ok: boolean; error?: string }>
  ): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error || 'Harness action failed')
        return false
      }
      await refresh()
      return true
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Harness action failed')
      return false
    } finally {
      setBusy(false)
    }
  }

  const persistQueueOrder = async (orderedTaskIds: string[]) =>
    runHarnessAction(() => window.nexusAPI.reorderHarnessTasks(projectId, orderedTaskIds))

  const nudgeTask = async (taskId: string, direction: -1 | 1) => {
    const index = runnableTasks.findIndex((task) => task.id === taskId)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= runnableTasks.length) return
    const orderedTaskIds = runnableTasks.map((task) => task.id)
    ;[orderedTaskIds[index], orderedTaskIds[targetIndex]] = [
      orderedTaskIds[targetIndex],
      orderedTaskIds[index]
    ]
    await persistQueueOrder(orderedTaskIds)
  }

  const toggleAutoContinue = async (task: HarnessTask) => {
    await runHarnessAction(() =>
      window.nexusAPI.setHarnessTaskAutoContinue(projectId, task.id, !task.autoContinue)
    )
  }

  const changePriority = async (task: HarnessTask, priority: PlanningPriority) => {
    await runHarnessAction(() =>
      window.nexusAPI.setHarnessTaskPriority(projectId, task.id, priority)
    )
  }

  const cancelTask = async (task: HarnessTask) => {
    const ok = await confirm({
      title: `Cancel "${task.title}"?`,
      body: 'The execution record stays in history. Linked project work returns to Ready and can be queued again later.',
      confirmLabel: 'Cancel task',
      cancelLabel: 'Keep queued',
      tone: 'danger'
    })
    if (!ok) return
    await runHarnessAction(() => window.nexusAPI.cancelHarnessTask(projectId, task.id))
  }

  const startEmbeddedSession = async (taskId: string) => {
    await runHarnessAction(() => window.nexusAPI.startHarnessEmbeddedSession(projectId, taskId))
  }

  /** Builds the session's prompt in main, copies it, and shows the masked preview. */
  const copySessionPrompt = async (sessionId: string): Promise<boolean> => {
    setError(null)
    const result = await window.nexusAPI.copyHarnessSessionPrompt(projectId, sessionId)
    if (!result.ok) {
      setError(result.error)
      return false
    }
    setSessionPrompt({ sessionId, preview: result.value })
    setPromptCopied(true)
    setTimeout(() => setPromptCopied(false), 2000)
    return true
  }

  const showSessionPrompt = async (session: { id: string }) => {
    await copySessionPrompt(session.id)
  }

  const startSandboxedSession = async () => {
    const task = runnableTasks[0]
    if (!task) {
      setError('Add a pending task before starting an agent.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const configResult = await window.nexusAPI.getConfig()
      if (!configResult.ok) {
        setError(`Failed to read harness settings: ${configResult.error}`)
        return
      }
      if (!configResult.value.harness.enabled) {
        setError('Harness API is disabled. Enable it in Settings before starting an agent.')
        return
      }
      const port = configResult.value.harness.port
      if (!isHarnessPort(port)) {
        setError('Harness API has an invalid port. Set a port from 1 to 65535 in Settings.')
        return
      }
      const result = await window.nexusAPI.startHarnessTaskSession(projectId, task.id)
      if (!result.ok) {
        setError(result.error)
        return
      }
      await copySessionPrompt(result.value.id)
      await refresh()
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Failed to start agent session')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalBackdrop
      className="nexus-planning-modal-backdrop nexus-planning-task-queue-backdrop"
      onClose={onClose}
      canDismiss={!busy}
    >
      <section
        className="nexus-planning-modal nexus-planning-task-queue-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-task-queue-title"
      >
        <header>
          <h2 id="planning-task-queue-title">Nexus Harness</h2>
          <button type="button" aria-label="Close task queue" onClick={onClose} disabled={busy}>
            ×
          </button>
        </header>

        <div className="nexus-planning-task-queue-body">
          {error && (
            <div className="nexus-planning-error" role="alert">
              {error}
            </div>
          )}

          {sessionPrompt && (
            <details className="nexus-planning-task-queue-prompt" open>
              <summary>Agent session prompt</summary>
              <pre>{sessionPrompt.preview}</pre>
              <button type="button" onClick={() => void copySessionPrompt(sessionPrompt.sessionId)}>
                {promptCopied ? 'Copied' : 'Copy prompt'}
              </button>
            </details>
          )}

          {harnessState && (
            <WorkspaceBoundarySection
              harnessState={harnessState}
              workspaceComparison={boundary.workspaceComparison}
              workspaceComparisonBusy={boundary.workspaceComparisonBusy}
              refreshWorkspaceComparison={boundary.refreshWorkspaceComparison}
              importHumanCheckoutIntoControl={boundary.importHumanCheckoutIntoControl}
              openCodeWorkspace={(root) => {
                onClose()
                const params = new URLSearchParams({
                  tab: 'code',
                  rootLabel: root.label,
                  rootPath: root.path
                })
                navigate(`/project/${projectId}?${params.toString()}`)
              }}
              harnessBusy={busy}
              workspaceSlotsFull={workspaceSlotsFull}
              workspaceCapacity={workspaceCapacity}
              startedSessionPrompt={sessionPrompt?.preview ?? null}
              copyStartedSessionPrompt={async () => {
                if (!sessionPrompt) return false
                return copySessionPrompt(sessionPrompt.sessionId)
              }}
              startSandboxedSession={startSandboxedSession}
              setHarnessError={setError}
            />
          )}

          {boundary.harnessError && (
            <p className="nexus-planning-error" role="alert">
              {boundary.harnessError}
            </p>
          )}

          {/* The "N to review" badge counts these, and they used to be
              reachable only through a task row: once every task completed,
              the rows disappeared and the workspaces they pointed at became
              invisible while the badge still asked for a decision. */}
          {reviewSessions.length > 0 && (
            <section className="nexus-review-workspaces" aria-label="Workspaces awaiting review">
              <header>
                <h3>Awaiting your review</h3>
                <span>
                  {reviewSessions.length} finished workspace
                  {reviewSessions.length === 1 ? '' : 's'}
                </span>
              </header>
              <ul>
                {reviewSessions.map((session) => (
                  <li key={session.id}>
                    <div>
                      <strong>{session.title}</strong>
                      <small>
                        {session.statusNote || 'Finished — awaiting merge or discard'}
                        {session.workspace ? ` · ${session.workspace.branchName}` : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => setReviewSessionId(session.id)}
                    >
                      Review…
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {harnessState ? (
            <ExecutionQueueSection
              id={projectId}
              harnessState={harnessState}
              reviewSessions={reviewSessions}
              runnableHarnessTasks={runnableTasks}
              workspaceSlotsFull={workspaceSlotsFull}
              planningWorkItems={ws.workItems}
              planningMilestones={ws.milestones}
              harnessBusy={busy}
              openPlanningTask={(item) => {
                ws.openWorkItem(item)
                onClose()
              }}
              copyPlanningTaskHandoff={ws.copyAgentHandoff}
              startSandboxedSession={startSandboxedSession}
              startEmbeddedSession={startEmbeddedSession}
              nudgeHarnessTask={nudgeTask}
              toggleHarnessTaskAutoContinue={toggleAutoContinue}
              changeHarnessTaskPriority={changePriority}
              cancelHarnessTask={cancelTask}
              resumeSessionPrompt={showSessionPrompt}
              runHarnessAction={runHarnessAction}
              persistHarnessQueueOrder={persistQueueOrder}
              openSessionReview={setReviewSessionId}
              openSessionTranscript={ws.setTranscriptSessionId}
            />
          ) : (
            <p className="nexus-execution-queue-empty">
              The task queue is not available for this project yet.
            </p>
          )}
        </div>

        <footer>
          <span className="nexus-planning-task-queue-totals">
            {harnessState?.taskQueue.length ?? 0} total · {runnableTasks.length} queued
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy}>
            Close
          </button>
        </footer>
      </section>
      {reviewSessionId &&
        (() => {
          const session = [
            ...(harnessState?.reviewSessions ?? []),
            ...(harnessState?.activeSessions ?? [])
          ].find((candidate) => candidate.id === reviewSessionId)
          if (!session) return null
          return (
            <SessionReviewModal
              id={projectId}
              session={session}
              harnessBusy={busy}
              setHarnessError={setError}
              openCodeWorkspace={(root) => {
                onClose()
                const params = new URLSearchParams({
                  tab: 'code',
                  rootLabel: root.label,
                  rootPath: root.path
                })
                navigate(`/project/${projectId}?${params.toString()}`)
              }}
              runHarnessAction={runHarnessAction}
              onClose={() => setReviewSessionId(null)}
            />
          )
        })()}
    </ModalBackdrop>
  )
}
