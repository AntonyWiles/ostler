import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { HarnessTask, PlanningPriority } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import type { ProjectViewProps } from '../../navigation/view-props'
import { projectPath } from '../../navigation/paths'
import { isHarnessPort } from '@shared/harness-url'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { ExecutionQueueSection } from '../planning/ExecutionQueueSection'
import { WorkspaceBoundarySection } from '../planning/WorkspaceBoundarySection'
import { SessionReviewModal } from '../planning/SessionReviewModal'
import { AgentQuestionsPanel } from '../planning/AgentQuestionsPanel'
import { useWorkspaceComparison } from '../../hooks/useWorkspaceComparison'
import { useConfirm } from '../../ui'
import '../ProjectDetailView.css'

/**
 * The project's agent work as a page (information-architecture.md, "Project
 * workspace views"): the queue status and the switches that govern it, the
 * workspace boundary, sessions awaiting review and the execution queue with
 * its emergency controls. It was the "Nexus Harness" dialog; session review
 * and transcripts stay dialogs opened from here.
 */
export function AgentsTab({ project, ws }: ProjectViewProps) {
  const projectId = project.id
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
  // Derived once in the planning workspace so the board and this page cannot
  // disagree about what is runnable or whether a slot is free.
  const runnableTasks = ws.runnableHarnessTasks
  const workspaceCapacity = ws.queueSummary.capacity
  const workspaceSlotsFull = ws.workspaceSlotsFull

  useEffect(() => {
    // Only on open -- the section carries its own refresh control.
    void boundary.refreshWorkspaceComparison()
  }, [projectId])

  const openCodeWorkspace = (root: { label: string; path: string }) =>
    navigate(projectPath(projectId, 'files', { rootLabel: root.label, rootPath: root.path }))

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
        setError(result.error || "That didn't work. Try again.")
        return false
      }
      await refresh()
      return true
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "That didn't work. Try again.")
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
      body: 'Its history is kept. The task goes back to Ready, so you can queue it again later.',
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
      setError('Queue a task before you start an agent.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const configResult = await window.nexusAPI.getConfig()
      if (!configResult.ok) {
        setError(`Couldn't read the Agent API settings: ${configResult.error}`)
        return
      }
      if (!configResult.value.harness.enabled) {
        setError(
          'The Agent API is off. Turn it on in Settings › Agents before you start a connected agent.'
        )
        return
      }
      const port = configResult.value.harness.port
      if (!isHarnessPort(port)) {
        setError("The Agent API port isn't valid. Set a port from 1 to 65535 in Settings › Agents.")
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
      setError(
        startError instanceof Error
          ? startError.message
          : "Couldn't start the agent run. Try again."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="nexus-agents-view">
      <AgentControls ws={ws} />
      {ws.pendingQuestions.length > 0 && <AgentQuestionsPanel ws={ws} />}

      <div className="nexus-planning-task-queue-body">
        {error && (
          <div className="nexus-planning-error" role="alert">
            {error}
          </div>
        )}

        {sessionPrompt && (
          <details className="nexus-planning-task-queue-prompt" open>
            <summary>Agent prompt</summary>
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
            openCodeWorkspace={openCodeWorkspace}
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
          <section className="nexus-review-workspaces" aria-label="Changes waiting for review">
            <header>
              <h3>Waiting for your review</h3>
              <span>{plural(reviewSessions.length, 'finished agent run')}</span>
            </header>
            <ul>
              {reviewSessions.map((session) => (
                <li key={session.id}>
                  <div>
                    <strong>{session.title}</strong>
                    <small>{session.statusNote || 'Finished: accept or discard the changes'}</small>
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
            openPlanningTask={(item) => ws.openWorkItem(item)}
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
            The agent queue isn't available for this project yet.
          </p>
        )}

        <p className="nexus-planning-task-queue-totals">
          {harnessState?.taskQueue.length ?? 0} total · {runnableTasks.length} queued
        </p>
      </div>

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
              openCodeWorkspace={openCodeWorkspace}
              runHarnessAction={runHarnessAction}
              onClose={() => setReviewSessionId(null)}
            />
          )
        })()}
    </div>
  )
}

/**
 * The queue status, the switch that decides whether queued work starts by
 * itself, and "Watch agent": next to the queue they govern.
 */
function AgentControls({ ws }: { ws: PlanningWorkspace }) {
  const summary = ws.queueSummary
  return (
    <section className="nexus-planning-command-bar" aria-label="Agent controls">
      <div className="nexus-planning-actions">
        <span
          role="status"
          className={`btn btn-secondary nexus-planning-queue-status${
            summary.running > 0 ? ' is-running' : ''
          }`}
          title={
            `${summary.running} in progress · ${summary.starting} starting · ` +
            `${summary.queued} queued · ${summary.waiting} waiting on dependencies · ` +
            `${summary.review} waiting for review · ` +
            `${plural(summary.sessions, 'open agent run')} · ` +
            `agent workspaces ${summary.capacity.used}/${summary.capacity.maximum}`
          }
        >
          <span className="nexus-planning-queue-dot" />
          {summary.running > 0
            ? `${summary.running} running`
            : summary.starting > 0
              ? `${summary.starting} starting`
              : 'Idle'}
          {summary.queued > 0 && (
            <span className="nexus-planning-queue-count">{summary.queued} queued</span>
          )}
          {summary.review > 0 && (
            <span className="nexus-planning-queue-count is-review">{summary.review} to review</span>
          )}
        </span>
        <button
          className={`btn btn-secondary nexus-planning-autodispatch${
            ws.autoDispatch?.enabled ? ' is-on' : ''
          }`}
          disabled={ws.busy || !ws.autoDispatch}
          aria-pressed={Boolean(ws.autoDispatch?.enabled)}
          title={
            ws.autoDispatch?.enabled
              ? ws.workspaceSlotsFull
                ? `Queued tasks run automatically, but every agent workspace is in use (${summary.capacity.used}/${summary.capacity.maximum}). Accept or discard the changes from a finished agent run to free one, and the queue moves on by itself.`
                : `Queued tasks run automatically, up to ${plural(ws.autoDispatch.maxConcurrentEmbeddedSessions, 'built-in agent')} at a time. Click to turn this off.`
              : `Queued tasks wait for you to press Run. Click to let ${BRAND.name} run them automatically.`
          }
          onClick={() => void ws.setAutoDispatchEnabled(!ws.autoDispatch?.enabled)}
        >
          {ws.autoDispatch?.enabled ? '▶▶ Run automatically: on' : '⏸ Run automatically: off'}
          {/* Auto-dispatch on and nothing starting is almost always a
              workspace slot held by a finished session nobody has
              accepted. Say so here rather than leaving it looking broken. */}
          {ws.autoDispatch?.enabled && ws.workspaceSlotsFull && (
            <span className="nexus-planning-queue-count is-review">
              waiting: agent workspaces {summary.capacity.used}/{summary.capacity.maximum}
            </span>
          )}
        </button>
        {ws.autoDispatch?.enabled && (
          <label
            className="nexus-planning-autodispatch-concurrency"
            title={`How many built-in agents may run at once (up to 4, the number of agent workspaces a project has). ${summary.running} running now, ${summary.capacity.used}/${summary.capacity.maximum} agent workspaces in use.`}
          >
            <span>Agents</span>
            <select
              aria-label="Most built-in agents running at once"
              value={ws.autoDispatch.maxConcurrentEmbeddedSessions}
              disabled={ws.busy}
              onChange={(event) => void ws.setAutoDispatchConcurrency(Number(event.target.value))}
            >
              {[1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
        )}
        {ws.autoDispatch?.enabled && (
          <button
            className={`btn btn-secondary nexus-planning-autodispatch${
              ws.autoDispatch.autoQueueReadyWork ? ' is-on' : ''
            }`}
            disabled={ws.busy}
            aria-pressed={ws.autoDispatch.autoQueueReadyWork}
            title={
              ws.autoDispatch.autoQueueReadyWork
                ? 'Ready tasks are queued for you as soon as they are ready. Click to queue them yourself instead.'
                : 'Queue Ready tasks automatically, including ones that depend on open tasks; they wait in the queue and start on their own.'
            }
            onClick={() => void ws.setAutoQueueReadyWork(!ws.autoDispatch?.autoQueueReadyWork)}
          >
            {ws.autoDispatch.autoQueueReadyWork
              ? '↻ Queue Ready tasks: on'
              : '↻ Queue Ready tasks: off'}
          </button>
        )}
        {ws.watchableSessions.length > 0 && (
          <button
            className={`btn nexus-planning-watch-agents${
              ws.watchableSessions.some((session) => session.blocked) ? ' is-blocked' : ''
            }`}
            onClick={() =>
              ws.setTranscriptSessionId(
                ws.watchableSessions.find((session) => session.blocked)?.id ??
                  ws.watchableSessions[0].id
              )
            }
            title={
              'Open the live transcript: every message, tool call and command, as it happens.\n' +
              ws.watchableSessions
                .map((session) => `${session.title}${session.blocked ? ' (waiting on you)' : ''}`)
                .join('\n')
            }
          >
            <span className="status-dot status-dot-active" />
            Watch agent
            {ws.watchableSessions.length > 1 && (
              <span className="nexus-planning-queue-count">{ws.watchableSessions.length}</span>
            )}
          </button>
        )}
      </div>
    </section>
  )
}
