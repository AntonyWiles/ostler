import React, { useEffect, useState } from 'react'
import {
  HarnessProjectState,
  HarnessSession,
  HarnessTask,
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  ProjectAutoDispatchConfig
} from '@shared/nexus-api'
import { useSearchFilter } from '../../hooks/useSearchFilter'
import {
  AgentTaskMenuState,
  getHarnessTaskStage,
  HARNESS_TASK_FILTERS,
  HarnessTaskStage
} from '../project-detail/types'
import { sessionOwnsTask } from '../../hooks/usePlanningWorkspace'
import { plural } from '@shared/plural'
import { useConfirm } from '../../ui'

interface ExecutionQueueSectionProps {
  id: string
  harnessState: HarnessProjectState
  reviewSessions: HarnessSession[]
  runnableHarnessTasks: HarnessTask[]
  workspaceSlotsFull: boolean
  planningWorkItems: PlanningWorkItem[]
  planningMilestones: PlanningMilestone[]
  harnessBusy: boolean
  openPlanningTask: (task: PlanningWorkItem) => void
  copyPlanningTaskHandoff: (task: PlanningWorkItem) => Promise<void>
  setAgentTaskMenu?: (menu: AgentTaskMenuState) => void
  startSandboxedSession: () => Promise<void>
  startEmbeddedSession: (taskId: string) => Promise<void>
  nudgeHarnessTask: (taskId: string, direction: -1 | 1) => Promise<void>
  toggleHarnessTaskAutoContinue: (task: HarnessTask) => Promise<void>
  changeHarnessTaskPriority: (task: HarnessTask, priority: PlanningPriority) => Promise<void>
  cancelHarnessTask: (task: HarnessTask) => Promise<void>
  /** Copies the session's prompt again (built in main) and shows its masked preview. */
  resumeSessionPrompt: (session: { id: string }) => Promise<void>
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
  persistHarnessQueueOrder: (orderedTaskIds: string[]) => Promise<boolean>
  openSessionReview?: (sessionId: string) => void
  openSessionTranscript?: (sessionId: string) => void
}

export function ExecutionQueueSection({
  id,
  harnessState,
  reviewSessions,
  runnableHarnessTasks,
  workspaceSlotsFull,
  planningWorkItems,
  planningMilestones,
  harnessBusy,
  openPlanningTask,
  copyPlanningTaskHandoff,
  setAgentTaskMenu,
  startSandboxedSession,
  startEmbeddedSession,
  nudgeHarnessTask,
  toggleHarnessTaskAutoContinue,
  changeHarnessTaskPriority,
  cancelHarnessTask,
  resumeSessionPrompt,
  runHarnessAction,
  persistHarnessQueueOrder,
  openSessionReview,
  openSessionTranscript
}: ExecutionQueueSectionProps) {
  const confirm = useConfirm()
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDetails, setTaskDetails] = useState('')
  const [taskPriority, setTaskPriority] = useState<PlanningPriority>('medium')
  const executionFilter = useSearchFilter({ stage: 'all', priority: 'all', completed: 'hidden' })
  const harnessTaskQuery = executionFilter.query
  const setHarnessTaskQuery = executionFilter.setQuery
  const harnessTaskFilter = executionFilter.filters.stage as HarnessTaskStage | 'all'
  const setHarnessTaskFilter = (value: HarnessTaskStage | 'all') =>
    executionFilter.setFilterValue('stage', value)
  const harnessTaskPriorityFilter = executionFilter.filters.priority as PlanningPriority | 'all'
  const setHarnessTaskPriorityFilter = (value: PlanningPriority | 'all') =>
    executionFilter.setFilterValue('priority', value)
  const includeCompleted = executionFilter.filters.completed === 'shown'
  const setIncludeCompleted = (value: boolean) =>
    executionFilter.setFilterValue('completed', value ? 'shown' : 'hidden')
  /**
   * Finished work is history, not queue: it accumulates forever and pushed the
   * rows you can still act on down the list. Selecting the Complete stage
   * explicitly is itself a request to see them, so the default only applies
   * while some other stage is selected.
   */
  const hideCompleted = !includeCompleted && harnessTaskFilter !== 'complete'
  const [draggedHarnessTaskId, setDraggedHarnessTaskId] = useState<string | null>(null)
  const [autoDispatchConfig, setAutoDispatchConfig] = useState<ProjectAutoDispatchConfig | null>(
    null
  )

  useEffect(() => {
    if (!id) return
    void window.nexusAPI.getProjectAutoDispatchConfig(id).then((res) => {
      if (res.ok) setAutoDispatchConfig(res.value)
    })
  }, [id])

  const moveHarnessTask = async (sourceTaskId: string, targetTaskId: string) => {
    if (sourceTaskId === targetTaskId) return
    const orderedTaskIds = runnableHarnessTasks.map((task) => task.id)
    const sourceIndex = orderedTaskIds.indexOf(sourceTaskId)
    const targetIndex = orderedTaskIds.indexOf(targetTaskId)
    if (sourceIndex < 0 || targetIndex < 0) return
    const [moved] = orderedTaskIds.splice(sourceIndex, 1)
    orderedTaskIds.splice(targetIndex, 0, moved)
    await persistHarnessQueueOrder(orderedTaskIds)
  }

  const cancelAllQueued = async () => {
    if (runnableHarnessTasks.length === 0) return
    const ok = await confirm({
      title: `Cancel all ${plural(runnableHarnessTasks.length, 'queued agent run')}?`,
      body: 'Their history is kept and their tasks go back to Ready, so you can queue each one again later.',
      confirmLabel: 'Cancel all queued runs',
      cancelLabel: 'Keep queued',
      tone: 'danger'
    })
    if (!ok) return
    for (const task of runnableHarnessTasks) {
      await cancelHarnessTask(task)
    }
  }

  /** Reordering one step at a time meant ten clicks to promote the last task. */
  const moveHarnessTaskToEdge = async (taskId: string, edge: 'top' | 'bottom') => {
    const orderedTaskIds = runnableHarnessTasks.map((task) => task.id)
    const index = orderedTaskIds.indexOf(taskId)
    if (index < 0) return
    const [moved] = orderedTaskIds.splice(index, 1)
    if (edge === 'top') orderedTaskIds.unshift(moved)
    else orderedTaskIds.push(moved)
    await persistHarnessQueueOrder(orderedTaskIds)
  }

  const sortHarnessQueueByPriority = async () => {
    const weight: Record<PlanningPriority, number> = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1
    }
    const orderedTaskIds = runnableHarnessTasks
      .map((task, index) => ({
        task,
        index,
        priority:
          planningWorkItems.find(
            (item) => item.linkedHarnessTaskId === task.id || item.id === task.planningWorkItemId
          )?.priority ?? task.priority
      }))
      .sort(
        (left, right) => weight[right.priority] - weight[left.priority] || left.index - right.index
      )
      .map(({ task }) => task.id)
    await persistHarnessQueueOrder(orderedTaskIds)
  }

  const completedTaskCount = harnessState.taskQueue.filter(
    (task) => getHarnessTaskStage(task) === 'complete'
  ).length

  const harnessTaskCounts = new Map(
    HARNESS_TASK_FILTERS.map(({ value }) => [
      value,
      value === 'all'
        ? // The "Open" chip counts what selecting it would actually show.
          (harnessState.taskQueue.length ?? 0) - (hideCompleted ? completedTaskCount : 0)
        : (harnessState.taskQueue.filter((task) => getHarnessTaskStage(task) === value).length ?? 0)
    ])
  )

  // Work you can act on first. With "all" selected the queue was ordered by
  // creation, so a long tail of completed tasks sat above everything still to
  // run -- the actionable rows were the ones you had to scroll to find.
  const STAGE_ORDER: Record<string, number> = {
    claimed: 0,
    starting: 1,
    queued: 2,
    complete: 3,
    cancelled: 4
  }

  const filteredHarnessTasks = (harnessState.taskQueue ?? []).filter((task) => {
    const query = harnessTaskQuery.trim().toLowerCase()
    const linkedWork = planningWorkItems.find(
      (item) => item.linkedHarnessTaskId === task.id || item.id === task.planningWorkItemId
    )
    const priority = linkedWork?.priority ?? task.priority
    return (
      !(hideCompleted && getHarnessTaskStage(task) === 'complete') &&
      (harnessTaskFilter === 'all' || getHarnessTaskStage(task) === harnessTaskFilter) &&
      (harnessTaskPriorityFilter === 'all' || priority === harnessTaskPriorityFilter) &&
      (!query ||
        task.title.toLowerCase().includes(query) ||
        task.details.toLowerCase().includes(query) ||
        linkedWork?.title.toLowerCase().includes(query))
    )
  })

  const orderedHarnessTasks =
    harnessTaskFilter === 'all'
      ? [...filteredHarnessTasks].sort(
          (left, right) =>
            (STAGE_ORDER[getHarnessTaskStage(left)] ?? 9) -
            (STAGE_ORDER[getHarnessTaskStage(right)] ?? 9)
        )
      : filteredHarnessTasks

  return (
    <section
      className="nexus-project-detail-agent-section nexus-execution-queue"
      aria-label="Agent execution queue"
    >
      <header className="nexus-execution-queue-header">
        <h3>Agent queue</h3>
        <span className="nexus-execution-queue-total">
          <strong>{harnessState.taskQueue.length}</strong>
          {harnessState.taskQueue.length === 1 ? ' task' : ' tasks'}
        </span>
      </header>

      <div className="nexus-execution-queue-stats" aria-label="Agent run status">
        {HARNESS_TASK_FILTERS.map((filter) => (
          <button
            type="button"
            key={filter.value}
            className={harnessTaskFilter === filter.value ? 'active' : ''}
            aria-pressed={harnessTaskFilter === filter.value}
            onClick={() => setHarnessTaskFilter(filter.value)}
          >
            <strong>{harnessTaskCounts.get(filter.value) ?? 0}</strong>
            <span>{filter.label}</span>
          </button>
        ))}
      </div>

      <div className="nexus-execution-queue-toolbar">
        <input
          value={harnessTaskQuery}
          onChange={(event) => setHarnessTaskQuery(event.target.value)}
          placeholder="Search agent runs"
          aria-label="Search agent runs"
        />
        <select
          value={harnessTaskPriorityFilter}
          onChange={(event) =>
            setHarnessTaskPriorityFilter(event.target.value as PlanningPriority | 'all')
          }
          aria-label="Filter agent runs by priority"
        >
          <option value="all">All priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <label
          className="nexus-execution-queue-completed-toggle"
          title="Completed tasks are hidden by default so the queue shows work you can still act on."
        >
          <input
            type="checkbox"
            checked={includeCompleted}
            onChange={(event) => setIncludeCompleted(event.target.checked)}
          />
          <span>Include completed{completedTaskCount > 0 ? ` (${completedTaskCount})` : ''}</span>
        </label>
        <span>
          Showing {filteredHarnessTasks.length} of {harnessState.taskQueue.length}
        </span>
        <button
          type="button"
          disabled={harnessBusy || runnableHarnessTasks.length < 2}
          onClick={() => void sortHarnessQueueByPriority()}
        >
          Sort queue by priority
        </button>
        <button
          type="button"
          className="nexus-execution-queue-cancel-all"
          disabled={harnessBusy || runnableHarnessTasks.length === 0}
          title="Cancel every queued agent run. Their tasks go back to Ready."
          onClick={() => void cancelAllQueued()}
        >
          Clear queue
        </button>
        <div
          className="nexus-queue-auto-dispatch-status"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            marginLeft: 'auto',
            fontSize: '12px'
          }}
        >
          <span
            className={
              autoDispatchConfig?.enabled
                ? 'status-dot status-dot-active'
                : 'status-dot status-dot-inactive'
            }
            title={
              autoDispatchConfig?.enabled
                ? 'Queued tasks run automatically'
                : "Queued tasks don't run automatically"
            }
          />
          <span
            style={{
              color: autoDispatchConfig?.enabled ? '#93c5fd' : 'var(--text-secondary, #a0a0a0)'
            }}
          >
            Run queued tasks automatically:{' '}
            <strong>
              {autoDispatchConfig?.enabled
                ? `On (up to ${autoDispatchConfig.maxConcurrentEmbeddedSessions} at once)`
                : 'Off'}
            </strong>
          </span>
        </div>
        {executionFilter.isFiltered && (
          <button type="button" onClick={executionFilter.clearAll}>
            Clear filters
          </button>
        )}
      </div>

      {filteredHarnessTasks.length > 0 ? (
        <ol className="nexus-execution-task-list" aria-label="Agent run list">
          {orderedHarnessTasks.map((task) => {
            const stage = getHarnessTaskStage(task)
            const linkedWork = planningWorkItems.find(
              (item) => item.linkedHarnessTaskId === task.id || item.id === task.planningWorkItemId
            )
            const linkedMilestone = linkedWork
              ? planningMilestones.find((milestone) => milestone.id === linkedWork.milestoneId)
              : null
            const session = [...harnessState.activeSessions, ...reviewSessions].find((candidate) =>
              sessionOwnsTask(candidate, task)
            )
            const queuePosition = runnableHarnessTasks.findIndex(
              (candidate) => candidate.id === task.id
            )
            return (
              <li
                key={task.id}
                className={`nexus-execution-task nexus-execution-task--${stage}${draggedHarnessTaskId === task.id ? ' nexus-execution-task--dragging' : ''}`}
                draggable={stage === 'queued' && !harnessBusy}
                onContextMenu={(event) => {
                  if (!setAgentTaskMenu) return
                  event.preventDefault()
                  setAgentTaskMenu({
                    kind: 'execution',
                    id: task.id,
                    x: event.clientX,
                    y: event.clientY
                  })
                }}
                onDragStart={(event) => {
                  if (stage !== 'queued') return
                  setDraggedHarnessTaskId(task.id)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', task.id)
                }}
                onDragOver={(event) => {
                  if (stage === 'queued' && draggedHarnessTaskId) {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const sourceTaskId =
                    draggedHarnessTaskId || event.dataTransfer.getData('text/plain')
                  if (sourceTaskId && stage === 'queued') {
                    void moveHarnessTask(sourceTaskId, task.id)
                  }
                }}
                onDragEnd={() => setDraggedHarnessTaskId(null)}
              >
                <div className="nexus-execution-task-heading">
                  {stage === 'queued' && (
                    <span
                      className="nexus-execution-task-drag-handle"
                      title="Drag to reorder the queue"
                      aria-hidden="true"
                    >
                      ⋮⋮
                    </span>
                  )}
                  <span
                    className={`nexus-execution-task-state nexus-execution-task-state--${stage}`}
                  >
                    {stage === 'queued'
                      ? queuePosition === 0
                        ? 'Next to start'
                        : `Queued #${queuePosition + 1}`
                      : stage === 'starting'
                        ? 'Starting'
                        : stage === 'claimed'
                          ? 'In progress'
                          : stage === 'complete'
                            ? 'Complete'
                            : 'Cancelled'}
                  </span>
                  <div>
                    <h4>{task.title}</h4>
                    {task.autoContinue && (
                      <span className="nexus-auto-queue-badge">↻ Auto-continue</span>
                    )}
                    {task.hold && (
                      <span
                        className="nexus-auto-queue-badge"
                        style={{ background: '#f59e0b', color: '#000' }}
                      >
                        ⏸ On hold
                      </span>
                    )}
                    {/* Distinct from a hold: nobody paused this and nobody has
                        to release it. It queues itself forward as the work it
                        depends on finishes. */}
                    {(task.waitingOnDependencies ?? 0) > 0 && (
                      <span
                        className="nexus-auto-queue-badge"
                        title="Queued. It starts on its own once the tasks it depends on are done; you don't need to do anything."
                      >
                        ⏳ Waiting on {task.waitingOnDependencies}{' '}
                        {task.waitingOnDependencies === 1 ? 'dependency' : 'dependencies'}
                      </span>
                    )}
                    <p>{task.details || 'No details were given.'}</p>
                  </div>
                </div>

                <div className="nexus-execution-task-context">
                  {linkedWork ? (
                    <button type="button" onClick={() => openPlanningTask(linkedWork)}>
                      {stage === 'cancelled' ? 'Returned to project planning' : 'Open task'}
                      {linkedMilestone ? ` · ${linkedMilestone.name}` : ''}
                    </button>
                  ) : (
                    <span>One-off agent run</span>
                  )}
                  <label className="nexus-execution-task-priority">
                    Priority
                    <select
                      value={linkedWork?.priority ?? task.priority}
                      aria-label={`Priority for ${task.title}`}
                      disabled={harnessBusy || stage === 'cancelled'}
                      onChange={(event) =>
                        void changeHarnessTaskPriority(task, event.target.value as PlanningPriority)
                      }
                    >
                      <option value="critical">Critical</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    {linkedWork && stage !== 'cancelled' && (
                      <small>Kept in step with its task</small>
                    )}
                  </label>
                  {stage === 'starting' && (
                    <span>{session?.title || 'The agent'} is waiting to connect</span>
                  )}
                  {stage === 'claimed' && (
                    <span>{session?.title || 'An agent'} is working on this task</span>
                  )}
                  {/* Reviewing a finished run was the only way in; the reader
                      needs it most while the agent is still working. */}
                  {session && openSessionTranscript && stage !== 'cancelled' && (
                    <button
                      type="button"
                      className="nexus-execution-watch-button"
                      title="Open the live transcript: every message, tool call and command from this agent."
                      onClick={() => openSessionTranscript(session.id)}
                    >
                      {stage === 'claimed' || stage === 'starting' ? (
                        <>
                          <span className="status-dot status-dot-active" /> Watch live
                        </>
                      ) : (
                        'View transcript'
                      )}
                    </button>
                  )}
                  {stage === 'complete' && task.claimedBy && (
                    <span>Completed by {session?.title || 'an agent'}</span>
                  )}
                </div>

                <div className="nexus-execution-task-actions">
                  <div className="nexus-agent-task-glyphs">
                    {stage === 'queued' && queuePosition === 0 && (
                      <button
                        title="Run"
                        aria-label={`Run ${task.title}`}
                        disabled={harnessBusy || workspaceSlotsFull}
                        onClick={startSandboxedSession}
                      >
                        ▶
                      </button>
                    )}
                    {linkedWork && stage === 'queued' && (
                      <button
                        title="Copy prompt and token"
                        aria-label={`Copy handoff for ${task.title}`}
                        onClick={() => void copyPlanningTaskHandoff(linkedWork)}
                      >
                        ⧉
                      </button>
                    )}
                    {stage === 'queued' && (
                      <button
                        title={
                          task.autoContinue
                            ? 'Stop handing this on to the same agent'
                            : 'Hand this on to the same agent'
                        }
                        aria-label={`Hand ${task.title} on to the same agent`}
                        onClick={() => void toggleHarnessTaskAutoContinue(task)}
                      >
                        ↻
                      </button>
                    )}
                    {stage === 'queued' && (
                      <button
                        title={task.hold ? 'Take off hold' : 'Put on hold'}
                        aria-label={`Toggle hold for ${task.title}`}
                        onClick={() =>
                          void runHarnessAction(() =>
                            window.nexusAPI.setHarnessTaskHold(id, task.id, !task.hold)
                          )
                        }
                      >
                        {task.hold ? '▶' : '⏸'}
                      </button>
                    )}
                    {setAgentTaskMenu && (
                      <button
                        title="More actions"
                        aria-label={`More actions for ${task.title}`}
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect()
                          setAgentTaskMenu({
                            kind: 'execution',
                            id: task.id,
                            x: rect.right,
                            y: rect.bottom
                          })
                        }}
                      >
                        ⋯
                      </button>
                    )}
                    {stage === 'queued' && (
                      <button
                        className="danger"
                        title="Cancel agent run"
                        aria-label={`Cancel ${task.title}`}
                        onClick={() => void cancelHarnessTask(task)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  {stage === 'queued' && (
                    <div className="nexus-execution-task-order-actions">
                      <button
                        type="button"
                        aria-label={`Move ${task.title} to the front of the queue`}
                        title="Move to front"
                        disabled={harnessBusy || queuePosition === 0}
                        onClick={() => void moveHarnessTaskToEdge(task.id, 'top')}
                      >
                        ⤒
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${task.title} earlier`}
                        title="Move earlier"
                        disabled={harnessBusy || queuePosition === 0}
                        onClick={() => void nudgeHarnessTask(task.id, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${task.title} later`}
                        title="Move later"
                        disabled={harnessBusy || queuePosition === runnableHarnessTasks.length - 1}
                        onClick={() => void nudgeHarnessTask(task.id, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${task.title} to the back of the queue`}
                        title="Move to back"
                        disabled={harnessBusy || queuePosition === runnableHarnessTasks.length - 1}
                        onClick={() => void moveHarnessTaskToEdge(task.id, 'bottom')}
                      >
                        ⤓
                      </button>
                    </div>
                  )}
                  {stage === 'queued' && queuePosition === 0 && (
                    <button
                      type="button"
                      disabled={harnessBusy || workspaceSlotsFull}
                      title={
                        workspaceSlotsFull
                          ? 'Accept or discard the changes in a finished agent workspace before you start another task.'
                          : 'Starts a connected agent run for this task.'
                      }
                      onClick={startSandboxedSession}
                    >
                      Start this task
                    </button>
                  )}
                  {stage === 'queued' && queuePosition === 0 && (
                    <button
                      type="button"
                      disabled={harnessBusy || workspaceSlotsFull}
                      title={
                        workspaceSlotsFull
                          ? 'Accept or discard the changes in a finished agent workspace before you start another task.'
                          : `Runs this task with the built-in agent, instead of a connected agent you paste a prompt into.`
                      }
                      onClick={() => void startEmbeddedSession(task.id)}
                    >
                      Run with the built-in agent
                    </button>
                  )}
                  {stage === 'queued' && queuePosition > 0 && (
                    <span>
                      {queuePosition} task{queuePosition === 1 ? '' : 's'} ahead
                    </span>
                  )}
                  {stage === 'queued' && (
                    <button
                      type="button"
                      className="nexus-execution-task-cancel"
                      disabled={harnessBusy}
                      onClick={() => void cancelHarnessTask(task)}
                    >
                      Cancel task
                    </button>
                  )}
                  {stage === 'starting' && (
                    <>
                      <span>Waiting for the agent to connect</span>
                      {session && (
                        <button type="button" onClick={() => void resumeSessionPrompt(session)}>
                          Show prompt again
                        </button>
                      )}
                    </>
                  )}
                  {(stage === 'starting' || stage === 'claimed') && (
                    <button
                      type="button"
                      disabled={harnessBusy}
                      className="nexus-harness-danger"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Force release "${task.title}"?`,
                          body: 'Its agent stops owning it and the task can be run again. Use this only if the agent is stuck or gone.',
                          confirmLabel: 'Force release',
                          tone: 'danger'
                        })
                        if (!ok) return
                        runHarnessAction(() => window.nexusAPI.forceReleaseHarnessTask(id, task.id))
                      }}
                    >
                      Force release
                    </button>
                  )}
                  {stage === 'complete' && session?.workspace && openSessionReview && (
                    <button type="button" onClick={() => openSessionReview(session.id)}>
                      Review changes
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <div className="nexus-execution-queue-empty">
          {harnessState.taskQueue.length === 0
            ? 'The agent queue is empty. Queue a Ready task above, or add a one-off agent run below.'
            : hideCompleted && completedTaskCount === harnessState.taskQueue.length
              ? // Otherwise "nothing matches your filters" reads as a bug when
                // the user set no filters and the queue is simply all done.
                `Nothing left to run. ${plural(completedTaskCount, 'completed agent run')} ` +
                `${completedTaskCount === 1 ? 'is' : 'are'} hidden; ` +
                'tick "Include completed" to see them.'
              : 'No agent runs match your filters.'}
        </div>
      )}

      <details className="nexus-execution-task-add">
        <summary>Queue a one-off agent run</summary>
        <p>
          For unplanned work only. Create and prioritise project work as tasks on the board instead.
        </p>
        <div className="nexus-harness-form">
          <input
            value={taskTitle}
            onChange={(event) => setTaskTitle(event.target.value)}
            placeholder="What should the agent do?"
            aria-label="Agent run title"
          />
          <textarea
            rows={2}
            value={taskDetails}
            onChange={(event) => setTaskDetails(event.target.value)}
            placeholder="Scope, constraints, and expected result"
            aria-label="Agent run details"
          />
          <select
            value={taskPriority}
            onChange={(event) => setTaskPriority(event.target.value as PlanningPriority)}
            aria-label="Agent run priority"
          >
            <option value="critical">Critical priority</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
          <button
            type="button"
            disabled={harnessBusy || !taskTitle.trim()}
            onClick={async () => {
              const ok = await runHarnessAction(() =>
                window.nexusAPI.addHarnessTask(id, taskTitle, taskDetails, taskPriority)
              )
              if (ok) {
                setTaskTitle('')
                setTaskDetails('')
                setTaskPriority('medium')
              }
            }}
          >
            Add to queue
          </button>
        </div>
      </details>
    </section>
  )
}
