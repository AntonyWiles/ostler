import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { HarnessTask, PlanningPriority } from '@shared/nexus-api'
import { sessionOwnsTask, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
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
import { Badge, Button, InlineAlert, Select, Switch, useConfirm } from '../../ui'
import { Eye } from '../../ui/icons'
import { NeedsYouSection } from './agents/NeedsYouSection'
import { RunningNowSection } from './agents/RunningNowSection'
import { RecentRunsSection } from './agents/RecentRunsSection'
import '../planning/AgentsView.css'

/**
 * The project's agent work as a control room (P7.2): the status and the
 * switches that govern the queue, then Needs you (questions and runs waiting
 * for review), Running now, the Queue with its emergency controls, Recent
 * runs, and Bring agent work into your folder. Session review and
 * transcripts stay dialogs opened from here.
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
    <div className="agents-view">
      <AgentControls ws={ws} />

      {error && (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      )}

      {sessionPrompt && (
        <details className="agents-disclosure agents-prompt" open>
          <summary>Agent prompt</summary>
          <pre>{sessionPrompt.preview}</pre>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copySessionPrompt(sessionPrompt.sessionId)}
          >
            {promptCopied ? 'Copied' : 'Copy prompt'}
          </Button>
        </details>
      )}

      {boundary.harnessError && <InlineAlert tone="danger">{boundary.harnessError}</InlineAlert>}

      {/* What needs you comes first: questions, then every finished run
          waiting for review. The "N to review" badge counts these, and they
          stay reachable here even once every task row has completed. */}
      <NeedsYouSection
        projectId={projectId}
        questions={ws.pendingQuestions.length > 0 ? <AgentQuestionsPanel ws={ws} /> : null}
        reviewSessions={reviewSessions}
        busy={busy}
        runHarnessAction={runHarnessAction}
        openSessionReview={setReviewSessionId}
      />

      <RunningNowSection
        projectId={projectId}
        sessions={harnessState?.activeSessions ?? []}
        tasks={harnessState?.taskQueue ?? []}
        busy={busy}
        runHarnessAction={runHarnessAction}
        openTranscript={ws.setTranscriptSessionId}
        openSessionReview={setReviewSessionId}
      />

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
        <p className="agents-muted">The agent queue isn't available for this project yet.</p>
      )}

      <RecentRunsSection
        projectId={projectId}
        refreshKey={harnessState}
        workItems={ws.workItems}
        openWorkItem={(item) => ws.openWorkItem(item)}
      />

      <section className="agents-group" aria-labelledby="agents-bring-into-folder">
        <header className="agents-section__header">
          <h3 id="agents-bring-into-folder">Bring agent work into your folder</h3>
        </header>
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
              task={harnessState?.taskQueue.find((task) => sessionOwnsTask(session, task))}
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
 * The queue summary as stat tiles, the switches that decide whether queued
 * work starts by itself, and "Watch agent": next to the queue they govern.
 */
function AgentControls({ ws }: { ws: PlanningWorkspace }) {
  const summary = ws.queueSummary
  const autoDispatch = ws.autoDispatch
  const blocked = ws.watchableSessions.some((session) => session.blocked)
  return (
    <section className="agents-section agents-controls" aria-label="Agent controls">
      <div className="agents-controls__top">
        <span
          role="status"
          className="agents-controls__state"
          data-running={summary.running > 0 || undefined}
          title={
            `${summary.running} in progress · ${summary.starting} starting · ` +
            `${summary.queued} queued · ${summary.waiting} waiting on dependencies · ` +
            `${summary.review} waiting for review · ` +
            `${plural(summary.sessions, 'open agent run')} · ` +
            `agent workspaces ${summary.capacity.used}/${summary.capacity.maximum}`
          }
        >
          <span className="agents-dot" aria-hidden="true" />
          {summary.running > 0
            ? `${summary.running} running`
            : summary.starting > 0
              ? `${summary.starting} starting`
              : 'Idle'}
        </span>
        {ws.watchableSessions.length > 0 && (
          <Button
            variant={blocked ? 'primary' : 'secondary'}
            icon={Eye}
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
            Watch agent
            {ws.watchableSessions.length > 1 && (
              <Badge tone="accent">{ws.watchableSessions.length}</Badge>
            )}
          </Button>
        )}
      </div>

      <dl className="agents-tiles">
        <div className="agents-tile">
          <dt>Running</dt>
          <dd>{summary.running}</dd>
        </div>
        <div className="agents-tile">
          <dt>Queued</dt>
          <dd>{summary.queued}</dd>
        </div>
        <div className="agents-tile" data-tone={summary.review > 0 ? 'warning' : undefined}>
          <dt>To review</dt>
          <dd>{summary.review}</dd>
        </div>
        <div className="agents-tile">
          <dt>Agent workspaces</dt>
          <dd>
            {summary.capacity.used}/{summary.capacity.maximum}
          </dd>
        </div>
      </dl>

      <div className="agents-controls__switches">
        <span
          title={
            autoDispatch?.enabled
              ? ws.workspaceSlotsFull
                ? `Queued tasks run automatically, but every agent workspace is in use (${summary.capacity.used}/${summary.capacity.maximum}). Accept or discard the changes from a finished agent run to free one, and the queue moves on by itself.`
                : `Queued tasks run automatically, up to ${plural(autoDispatch.maxConcurrentEmbeddedSessions, 'built-in agent')} at a time.`
              : `Queued tasks wait for you to press Run. Turn this on to let ${BRAND.name} run them automatically.`
          }
        >
          <Switch
            label="Run automatically"
            checked={Boolean(autoDispatch?.enabled)}
            disabled={ws.busy || !autoDispatch}
            onChange={() => void ws.setAutoDispatchEnabled(!autoDispatch?.enabled)}
          />
        </span>
        {/* Auto-dispatch on and nothing starting is almost always a
            workspace slot held by a finished session nobody has
            accepted. Say so here rather than leaving it looking broken. */}
        {autoDispatch?.enabled && ws.workspaceSlotsFull && (
          <Badge tone="warning">
            Waiting: agent workspaces {summary.capacity.used}/{summary.capacity.maximum}
          </Badge>
        )}
        {autoDispatch?.enabled && (
          <span
            title={`How many built-in agents may run at once (up to 4, the number of agent workspaces a project has). ${summary.running} running now, ${summary.capacity.used}/${summary.capacity.maximum} agent workspaces in use.`}
          >
            <Select
              label="Most built-in agents running at once"
              size="sm"
              value={String(autoDispatch.maxConcurrentEmbeddedSessions)}
              disabled={ws.busy}
              onChange={(event) => void ws.setAutoDispatchConcurrency(Number(event.target.value))}
              options={[1, 2, 3, 4].map((count) => ({
                value: String(count),
                label: String(count)
              }))}
            />
          </span>
        )}
        {autoDispatch?.enabled && (
          <span
            title={
              autoDispatch.autoQueueReadyWork
                ? 'Ready tasks are queued for you as soon as they are ready. Turn this off to queue them yourself instead.'
                : 'Queue Ready tasks automatically, including ones that depend on open tasks; they wait in the queue and start on their own.'
            }
          >
            <Switch
              label="Queue Ready tasks"
              checked={autoDispatch.autoQueueReadyWork}
              disabled={ws.busy}
              onChange={() => void ws.setAutoQueueReadyWork(!autoDispatch.autoQueueReadyWork)}
            />
          </span>
        )}
      </div>
    </section>
  )
}
