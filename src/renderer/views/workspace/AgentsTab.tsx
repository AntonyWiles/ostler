import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { HarnessTask, PlanningPriority } from '@shared/nexus-api'
import { sessionOwnsTask, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import type { ProjectViewProps } from '../../navigation/view-props'
import { projectPath } from '../../navigation/paths'
import { isHarnessPort } from '@shared/harness-url'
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
import { AgentHistorySection } from './agents/AgentHistorySection'
import '../planning/AgentsView.css'
import { t } from '@shared/i18n'

/**
 * The project's agent work as a control room (P7.2): the status and the
 * switches that govern the queue, then Needs you (questions and runs waiting
 * for review), Running now, the Queue with its emergency controls, Recent
 * runs, History (R5.3), and Bring agent work into your folder. Session review and
 * transcripts stay dialogs opened from here.
 */
export function AgentsTab({ project, ws }: ProjectViewProps) {
  const projectId = project.id
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  // True while a one-click start waits for the workspace to be prepared.
  const [preparingSession, setPreparingSession] = useState(false)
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
        setError(result.error || t('agents:agentsTab.didntWorkTryAgain'))
        return false
      }
      await refresh()
      return true
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : t('agents:agentsTab.didntWorkTryAgain')
      )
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
      title: t('agents:agentsTab.cancel', { taskTitle: task.title }),
      body: t('agents:agentsTab.historyKeptTaskGoes'),
      confirmLabel: t('agents:agentsTab.cancelTask'),
      cancelLabel: t('agents:agentsTab.keepQueued'),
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
      setError(t('agents:agentsTab.queueTaskBeforeStart'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const configResult = await window.nexusAPI.getConfig()
      if (!configResult.ok) {
        setError(t('agents:agentsTab.couldntReadAgentApi', { error: configResult.error }))
        return
      }
      if (!configResult.value.harness.enabled) {
        setError(t('agents:agentsTab.agentApiOffTurn'))
        return
      }
      const port = configResult.value.harness.port
      if (!isHarnessPort(port)) {
        setError(t('agents:agentsTab.agentApiPortIsnt'))
        return
      }
      setPreparingSession(true)
      const result = await window.nexusAPI.startHarnessTaskSession(projectId, task.id)
      setPreparingSession(false)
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
          : t('agents:agentsTab.couldntStartAgentRun')
      )
    } finally {
      setPreparingSession(false)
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
          <summary>{t('agents:agentsTab.agentPrompt')}</summary>
          <pre>{sessionPrompt.preview}</pre>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copySessionPrompt(sessionPrompt.sessionId)}
          >
            {promptCopied ? t('agents:agentsTab.copied') : t('agents:agentsTab.copyPrompt')}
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
        tasks={harnessState?.taskQueue}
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
          startingSession={preparingSession}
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
          chooseRunModel={(task) => ws.setRunModelTarget({ kind: 'change', task })}
        />
      ) : (
        <p className="agents-muted">{t('agents:agentsTab.agentQueueIsntAvailable')}</p>
      )}

      <RecentRunsSection
        projectId={projectId}
        refreshKey={harnessState}
        workItems={ws.workItems}
        openWorkItem={(item) => ws.openWorkItem(item)}
      />

      <AgentHistorySection projectId={projectId} refreshKey={harnessState} />

      <section className="agents-group" aria-labelledby="agents-bring-into-folder">
        <header className="agents-section__header">
          <h3 id="agents-bring-into-folder">{t('agents:agentsTab.bringAgentWorkInto')}</h3>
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
            startingSession={preparingSession}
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
    <section
      className="agents-section agents-controls"
      aria-label={t('agents:agentsTab.agentControls')}
    >
      <div className="agents-controls__top">
        <span
          role="status"
          className="agents-controls__state"
          data-running={summary.running > 0 || undefined}
          title={[
            t('agents:agentsTab.summary.inProgress', { count: summary.running }),
            t('agents:agentsTab.summary.starting', { count: summary.starting }),
            t('agents:agentsTab.summary.queued', { count: summary.queued }),
            t('agents:agentsTab.summary.waiting', { count: summary.waiting }),
            t('agents:agentsTab.summary.review', { count: summary.review }),
            t('agents:agentsTab.summary.openRuns', { count: summary.sessions }),
            t('agents:agentsTab.summary.workspaces', {
              used: summary.capacity.used,
              maximum: summary.capacity.maximum
            })
          ].join(' · ')}
        >
          <span className="agents-dot" aria-hidden="true" />
          {summary.running > 0
            ? t('agents:agentsTab.running2', { running: summary.running })
            : summary.starting > 0
              ? t('agents:agentsTab.starting', { starting: summary.starting })
              : t('agents:agentsTab.idle')}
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
            title={[
              t('agents:agentsTab.openLiveTranscriptEvery'),
              ...ws.watchableSessions.map((session) =>
                session.blocked
                  ? t('agents:agentsTab.sessionWaitingOnYou', { title: session.title })
                  : session.title
              )
            ].join('\n')}
          >
            {t('agents:agentsTab.watchAgent')}
            {ws.watchableSessions.length > 1 && (
              <Badge tone="accent">{ws.watchableSessions.length}</Badge>
            )}
          </Button>
        )}
      </div>

      <dl className="agents-tiles">
        <div className="agents-tile">
          <dt>{t('agents:agentsTab.running')}</dt>
          <dd>{summary.running}</dd>
        </div>
        <div className="agents-tile">
          <dt>{t('agents:agentsTab.queued')}</dt>
          <dd>{summary.queued}</dd>
        </div>
        <div className="agents-tile" data-tone={summary.review > 0 ? 'warning' : undefined}>
          <dt>{t('agents:agentsTab.review')}</dt>
          <dd>{summary.review}</dd>
        </div>
        <div className="agents-tile">
          <dt>{t('agents:agentsTab.agentWorkspaces')}</dt>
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
                ? t('agents:agentsTab.queuedTasksRunAutomatically', {
                    used: summary.capacity.used,
                    maximum: summary.capacity.maximum
                  })
                : t('agents:agentsTab.queuedTasksRunAutomatically2', {
                    count: autoDispatch.maxConcurrentEmbeddedSessions
                  })
              : t('agents:agentsTab.queuedTasksWaitPress')
          }
        >
          <Switch
            label={t('agents:agentsTab.runAutomatically')}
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
            {t('agents:agentsTab.waitingAgentWorkspaces', {
              used: summary.capacity.used,
              maximum: summary.capacity.maximum
            })}
          </Badge>
        )}
        {autoDispatch?.enabled && (
          <span
            title={t('agents:agentsTab.howManyBuiltAgents', {
              running: summary.running,
              used: summary.capacity.used,
              maximum: summary.capacity.maximum
            })}
          >
            <Select
              label={t('agents:agentsTab.mostBuiltAgentsRunning')}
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
                ? t('agents:agentsTab.readyTasksQueuedSoon')
                : t('agents:agentsTab.queueReadyTasksAutomatically')
            }
          >
            <Switch
              label={t('agents:agentsTab.queueReadyTasks')}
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
