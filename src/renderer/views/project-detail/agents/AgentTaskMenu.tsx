import React from 'react'
import {
  HarnessProjectState,
  HarnessSession,
  HarnessTask,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'
import { AgentTaskMenuState, getHarnessTaskStage, PROJECT_TASK_STATUSES } from '../types'

interface AgentTaskMenuProps {
  id: string
  agentTaskMenu: NonNullable<AgentTaskMenuState>
  setAgentTaskMenu: (menu: AgentTaskMenuState) => void
  planningWorkItems: PlanningWorkItem[]
  harnessState: HarnessProjectState | null
  reviewSessions: HarnessSession[]
  runnableHarnessTasks: HarnessTask[]
  workspaceSlotsFull: boolean
  planningTaskBusy: boolean
  projectedPlanningTaskStatus: (task: PlanningWorkItem) => PlanningWorkItemStatus
  canDeletePlanningTask: (task: PlanningWorkItem) => boolean
  onViewReport: (task: HarnessTask) => void
  openPlanningTask: (task: PlanningWorkItem) => void
  updatePlanningTask: (
    task: PlanningWorkItem,
    updates: Parameters<typeof window.nexusAPI.updatePlanningWorkItem>[1]
  ) => Promise<PlanningWorkItem | null>
  queuePlanningTask: (task: PlanningWorkItem) => Promise<void>
  copyPlanningTaskHandoff: (task: PlanningWorkItem) => Promise<void>
  deletePlanningTask: (task: PlanningWorkItem) => Promise<void>
  resumeSessionPrompt: (
    session: {
      id: string
      token: string
      workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
    },
    task: { title: string; details: string | null }
  ) => Promise<void>
  startSandboxedSession: () => Promise<void>
  startEmbeddedSession: (taskId: string) => Promise<void>
  nudgeHarnessTask: (taskId: string, direction: -1 | 1) => Promise<void>
  toggleHarnessTaskAutoContinue: (task: HarnessTask) => Promise<void>
  changeHarnessTaskPriority: (task: HarnessTask, priority: PlanningPriority) => Promise<void>
  cancelHarnessTask: (task: HarnessTask) => Promise<void>
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
}

export function AgentTaskMenu({
  id,
  agentTaskMenu,
  setAgentTaskMenu,
  planningWorkItems,
  harnessState,
  reviewSessions,
  runnableHarnessTasks,
  workspaceSlotsFull,
  planningTaskBusy,
  projectedPlanningTaskStatus,
  canDeletePlanningTask,
  onViewReport,
  openPlanningTask,
  updatePlanningTask,
  queuePlanningTask,
  copyPlanningTaskHandoff,
  deletePlanningTask,
  resumeSessionPrompt,
  startSandboxedSession,
  startEmbeddedSession,
  nudgeHarnessTask,
  toggleHarnessTaskAutoContinue,
  changeHarnessTaskPriority,
  cancelHarnessTask,
  runHarnessAction
}: AgentTaskMenuProps) {
  const planningTask =
    agentTaskMenu.kind === 'planning'
      ? planningWorkItems.find((item) => item.id === agentTaskMenu.id)
      : null
  const executionTask =
    agentTaskMenu.kind === 'execution'
      ? harnessState?.taskQueue.find((item) => item.id === agentTaskMenu.id)
      : null
  if (!planningTask && !executionTask) return null
  const linkedExecutionTask = planningTask
    ? harnessState?.taskQueue.find((task) => task.id === planningTask.linkedHarnessTaskId)
    : executionTask
  const stage = executionTask ? getHarnessTaskStage(executionTask) : null
  const linkedWork = executionTask
    ? planningWorkItems.find(
        (item) =>
          item.linkedHarnessTaskId === executionTask.id ||
          item.id === executionTask.planningWorkItemId
      )
    : null
  const queuePosition = executionTask
    ? runnableHarnessTasks.findIndex((item) => item.id === executionTask.id)
    : -1
  const executionSession = executionTask
    ? [...(harnessState?.activeSessions ?? []), ...reviewSessions].find(
        (candidate) =>
          candidate.id === executionTask.claimedBy || candidate.id === executionTask.reservedBy
      )
    : null

  return (
    <div
      className="nexus-agent-task-menu"
      role="menu"
      style={{
        left: Math.min(agentTaskMenu.x, window.innerWidth - 255),
        top: Math.min(agentTaskMenu.y, window.innerHeight - 430)
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {linkedExecutionTask?.report && (
        <>
          <button
            onClick={() => {
              setAgentTaskMenu(null)
              onViewReport(linkedExecutionTask)
            }}
          >
            📋 View agent's report
          </button>
          <div className="separator" />
        </>
      )}
      {planningTask && (
        <>
          <button
            onClick={() => {
              setAgentTaskMenu(null)
              openPlanningTask(planningTask)
            }}
          >
            ✎ Edit details
          </button>
          <div className="label">Move to</div>
          <div className="grid">
            {PROJECT_TASK_STATUSES.map((status) => (
              <button
                key={status.value}
                disabled={
                  planningTaskBusy ||
                  !!planningTask.linkedHarnessTaskId ||
                  projectedPlanningTaskStatus(planningTask) === status.value
                }
                onClick={() => {
                  setAgentTaskMenu(null)
                  void updatePlanningTask(planningTask, { status: status.value })
                }}
              >
                {status.label}
              </button>
            ))}
          </div>
          {!planningTask.linkedHarnessTaskId && planningTask.status === 'ready' && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void queuePlanningTask(planningTask)
              }}
            >
              ▶ Queue for agent
            </button>
          )}
          {planningTask.linkedHarnessTaskId && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void copyPlanningTaskHandoff(planningTask)
              }}
            >
              ⧉ Copy prompt + token
            </button>
          )}
          <div className="separator" />
          <button
            className="danger"
            disabled={!canDeletePlanningTask(planningTask)}
            onClick={() => {
              setAgentTaskMenu(null)
              void deletePlanningTask(planningTask)
            }}
          >
            × Delete task
          </button>
        </>
      )}
      {executionTask && (
        <>
          {linkedWork && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                openPlanningTask(linkedWork)
              }}
            >
              Open linked project task
            </button>
          )}
          {linkedWork && stage === 'queued' && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void copyPlanningTaskHandoff(linkedWork)
              }}
            >
              ⧉ Copy prompt + token
            </button>
          )}
          {stage === 'starting' && executionSession && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void resumeSessionPrompt(executionSession, executionTask)
              }}
            >
              ⧉ Show prompt again
            </button>
          )}
          {stage === 'queued' && queuePosition === 0 && (
            <button
              disabled={workspaceSlotsFull}
              onClick={() => {
                setAgentTaskMenu(null)
                void startSandboxedSession()
              }}
            >
              ▶ Start task
            </button>
          )}
          {stage === 'queued' && queuePosition === 0 && executionTask && (
            <button
              disabled={workspaceSlotsFull}
              onClick={() => {
                setAgentTaskMenu(null)
                void startEmbeddedSession(executionTask.id)
              }}
            >
              ▶ Start as embedded session
            </button>
          )}
          {stage === 'queued' && (
            <>
              <div className="label">Queue position</div>
              <div className="grid">
                <button
                  disabled={queuePosition <= 0}
                  onClick={() => {
                    setAgentTaskMenu(null)
                    void nudgeHarnessTask(executionTask.id, -1)
                  }}
                >
                  Move earlier
                </button>
                <button
                  disabled={queuePosition < 0 || queuePosition >= runnableHarnessTasks.length - 1}
                  onClick={() => {
                    setAgentTaskMenu(null)
                    void nudgeHarnessTask(executionTask.id, 1)
                  }}
                >
                  Move later
                </button>
              </div>
            </>
          )}
          {stage === 'queued' && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void toggleHarnessTaskAutoContinue(executionTask)
              }}
            >
              ↻ {executionTask.autoContinue ? 'Disable' : 'Enable'} auto-continue
            </button>
          )}
          {stage === 'queued' && (
            <button
              onClick={() => {
                setAgentTaskMenu(null)
                void runHarnessAction(() =>
                  window.nexusAPI.setHarnessTaskHold(id, executionTask.id, !executionTask.hold)
                )
              }}
            >
              {executionTask.hold ? '▶ Resume dispatch' : '⏸ Put on hold'}
            </button>
          )}
          <div className="label">Priority</div>
          <div className="grid">
            {(['critical', 'high', 'medium', 'low'] as PlanningPriority[]).map((priority) => (
              <button
                key={priority}
                disabled={
                  stage === 'cancelled' ||
                  (linkedWork?.priority ?? executionTask.priority) === priority
                }
                onClick={() => {
                  setAgentTaskMenu(null)
                  void changeHarnessTaskPriority(executionTask, priority)
                }}
              >
                {priority}
              </button>
            ))}
          </div>
          <div className="separator" />
          {stage === 'queued' && (
            <button
              className="danger"
              onClick={() => {
                setAgentTaskMenu(null)
                void cancelHarnessTask(executionTask)
              }}
            >
              × Cancel task
            </button>
          )}
          {(stage === 'starting' || stage === 'claimed') && (
            <button
              className="danger"
              onClick={() => {
                setAgentTaskMenu(null)
                if (confirm(`Force-release task "${executionTask.title}"?`))
                  void runHarnessAction(() =>
                    window.nexusAPI.forceReleaseHarnessTask(id, executionTask.id)
                  )
              }}
            >
              Force release
            </button>
          )}
        </>
      )}
    </div>
  )
}
