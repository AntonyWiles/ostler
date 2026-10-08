import { useEffect, useState } from 'react'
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
  getHarnessTaskStage,
  HARNESS_TASK_FILTERS,
  HarnessTaskStage
} from '../project-detail/types'
import { sessionOwnsTask } from '../../hooks/usePlanningWorkspace'
import { plural } from '@shared/plural'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  Menu,
  SearchField,
  Select,
  TextArea,
  TextField,
  useConfirm,
  type MenuEntry
} from '../../ui'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Eye,
  GripVertical,
  Hourglass,
  Icon,
  Inbox,
  Pause,
  Play,
  Repeat
} from '../../ui/icons'
import { AgentRunBadge } from './AgentRunBadge'
import './AgentsView.css'

const PRIORITY_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' }
]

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

  const forceRelease = async (task: HarnessTask) => {
    const ok = await confirm({
      title: `Force release "${task.title}"?`,
      body: 'Its agent stops owning it and the task can be run again. Use this only if the agent is stuck or gone.',
      confirmLabel: 'Force release',
      tone: 'danger'
    })
    if (!ok) return
    void runHarnessAction(() => window.nexusAPI.forceReleaseHarnessTask(id, task.id))
  }

  const slotsFullReason =
    'Accept or discard the changes in a finished agent workspace before you start another task.'

  return (
    <section className="agents-section agents-queue" aria-label="Agent execution queue">
      <header className="agents-section__header">
        <h3>Agent queue</h3>
        <span className="agents-section__meta">
          {plural(harnessState.taskQueue.length, 'task')}
        </span>
      </header>

      <div className="agents-stats" role="group" aria-label="Agent run status">
        {HARNESS_TASK_FILTERS.map((filter) => (
          <button
            type="button"
            key={filter.value}
            className="agents-stat"
            aria-pressed={harnessTaskFilter === filter.value}
            onClick={() => setHarnessTaskFilter(filter.value)}
          >
            <strong>{harnessTaskCounts.get(filter.value) ?? 0}</strong>
            <span>{filter.label}</span>
          </button>
        ))}
      </div>

      <div className="agents-queue__toolbar">
        <SearchField
          label="Search agent runs"
          hideLabel
          placeholder="Search agent runs"
          value={harnessTaskQuery}
          onChange={(event) => setHarnessTaskQuery(event.target.value)}
          className="agents-queue__search"
        />
        <Select
          label="Filter agent runs by priority"
          hideLabel
          size="sm"
          value={harnessTaskPriorityFilter}
          onChange={(event) =>
            setHarnessTaskPriorityFilter(event.target.value as PlanningPriority | 'all')
          }
          options={[{ value: 'all', label: 'All priorities' }, ...PRIORITY_OPTIONS]}
        />
        <span title="Completed tasks are hidden by default so the queue shows work you can still act on.">
          <Checkbox
            label={`Include completed${completedTaskCount > 0 ? ` (${completedTaskCount})` : ''}`}
            checked={includeCompleted}
            onChange={(event) => setIncludeCompleted(event.target.checked)}
          />
        </span>
        <span className="agents-queue__count">
          Showing {filteredHarnessTasks.length} of {harnessState.taskQueue.length}
        </span>
        {executionFilter.isFiltered && (
          <Button variant="ghost" size="sm" onClick={executionFilter.clearAll}>
            Clear filters
          </Button>
        )}
        <span className="agents-queue__spacer" />
        <Badge
          tone={autoDispatchConfig?.enabled ? 'success' : 'neutral'}
          icon={autoDispatchConfig?.enabled ? Play : Pause}
          title={
            autoDispatchConfig?.enabled
              ? 'Queued tasks run automatically'
              : "Queued tasks don't run automatically"
          }
        >
          Run queued tasks automatically:{' '}
          {autoDispatchConfig?.enabled
            ? `On (up to ${autoDispatchConfig.maxConcurrentEmbeddedSessions} at once)`
            : 'Off'}
        </Badge>
        <Button
          variant="secondary"
          size="sm"
          disabled={harnessBusy || runnableHarnessTasks.length < 2}
          onClick={() => void sortHarnessQueueByPriority()}
        >
          Sort queue by priority
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="agents-danger-text"
          disabled={harnessBusy || runnableHarnessTasks.length === 0}
          title="Cancel every queued agent run. Their tasks go back to Ready."
          onClick={() => void cancelAllQueued()}
        >
          Clear queue
        </Button>
      </div>

      {filteredHarnessTasks.length > 0 ? (
        <ol className="agents-queue__list nexus-execution-task-list" aria-label="Agent run list">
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
            const queued = stage === 'queued'
            const first = queued && queuePosition === 0
            const last = queuePosition === runnableHarnessTasks.length - 1
            const running = stage === 'starting' || stage === 'claimed'

            const menuEntries: MenuEntry[] = []
            if (first) {
              menuEntries.push({
                label: 'Run with the built-in agent',
                hint: workspaceSlotsFull
                  ? slotsFullReason
                  : 'Runs this task with the built-in agent, instead of a connected agent you paste a prompt into.',
                disabled: harnessBusy || workspaceSlotsFull,
                onSelect: () => void startEmbeddedSession(task.id)
              })
            }
            if (linkedWork && queued) {
              menuEntries.push({
                label: 'Copy prompt and token',
                onSelect: () => void copyPlanningTaskHandoff(linkedWork)
              })
            }
            if (queued) {
              menuEntries.push(
                {
                  label: task.autoContinue
                    ? 'Stop handing this on to the same agent'
                    : 'Hand this on to the same agent',
                  icon: Repeat,
                  onSelect: () => void toggleHarnessTaskAutoContinue(task)
                },
                {
                  label: task.hold ? 'Take off hold' : 'Put on hold',
                  icon: task.hold ? Play : Pause,
                  onSelect: () =>
                    void runHarnessAction(() =>
                      window.nexusAPI.setHarnessTaskHold(id, task.id, !task.hold)
                    )
                },
                { type: 'separator' },
                {
                  label: 'Cancel task',
                  tone: 'danger',
                  disabled: harnessBusy,
                  onSelect: () => void cancelHarnessTask(task)
                }
              )
            }
            if (running) {
              menuEntries.push({
                type: 'group',
                label: 'Emergency',
                items: [
                  {
                    label: 'Force release',
                    tone: 'danger',
                    hint: 'Only if the agent is stuck or gone.',
                    disabled: harnessBusy,
                    onSelect: () => void forceRelease(task)
                  }
                ]
              })
            }

            return (
              <li
                key={task.id}
                className={`agents-run nexus-execution-task${draggedHarnessTaskId === task.id ? ' is-dragging' : ''}`}
                data-stage={stage}
                draggable={queued && !harnessBusy}
                onDragStart={(event) => {
                  if (!queued) return
                  setDraggedHarnessTaskId(task.id)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', task.id)
                }}
                onDragOver={(event) => {
                  if (queued && draggedHarnessTaskId) {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const sourceTaskId =
                    draggedHarnessTaskId || event.dataTransfer.getData('text/plain')
                  if (sourceTaskId && queued) {
                    void moveHarnessTask(sourceTaskId, task.id)
                  }
                }}
                onDragEnd={() => setDraggedHarnessTaskId(null)}
              >
                <span className="agents-run__grip" title="Drag to reorder the queue">
                  {queued && <Icon icon={GripVertical} />}
                </span>

                <div className="agents-run__main">
                  <div className="agents-run__title-row">
                    <h4>{task.title}</h4>
                    <AgentRunBadge stage={stage} queuePosition={queuePosition} />
                    {task.autoContinue && (
                      <Badge icon={Repeat} tone="neutral">
                        Auto-continue
                      </Badge>
                    )}
                    {task.hold && (
                      <Badge icon={Pause} tone="warning">
                        On hold
                      </Badge>
                    )}
                    {/* Distinct from a hold: nobody paused this and nobody has
                        to release it. It queues itself forward as the work it
                        depends on finishes. */}
                    {(task.waitingOnDependencies ?? 0) > 0 && (
                      <Badge
                        icon={Hourglass}
                        tone="neutral"
                        title="Queued. It starts on its own once the tasks it depends on are done; you don't need to do anything."
                      >
                        Waiting on {task.waitingOnDependencies}{' '}
                        {task.waitingOnDependencies === 1 ? 'dependency' : 'dependencies'}
                      </Badge>
                    )}
                  </div>
                  <p className="agents-run__details">{task.details || 'No details were given.'}</p>
                  <div className="agents-run__context">
                    {linkedWork ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openPlanningTask(linkedWork)}
                      >
                        {stage === 'cancelled' ? 'Returned to project planning' : 'Open task'}
                        {linkedMilestone ? ` · ${linkedMilestone.name}` : ''}
                      </Button>
                    ) : (
                      <span>One-off agent run</span>
                    )}
                    {stage === 'starting' && (
                      <span>{session?.title || 'The agent'} is waiting to connect</span>
                    )}
                    {stage === 'claimed' && (
                      <span>{session?.title || 'An agent'} is working on this task</span>
                    )}
                    {stage === 'complete' && task.claimedBy && (
                      <span>Completed by {session?.title || 'an agent'}</span>
                    )}
                    {queued && queuePosition > 0 && (
                      <span>
                        {queuePosition} task{queuePosition === 1 ? '' : 's'} ahead
                      </span>
                    )}
                  </div>
                </div>

                <div className="agents-run__priority">
                  <Select
                    label={`Priority for ${task.title}`}
                    hideLabel
                    size="sm"
                    value={linkedWork?.priority ?? task.priority}
                    disabled={harnessBusy || stage === 'cancelled'}
                    onChange={(event) =>
                      void changeHarnessTaskPriority(task, event.target.value as PlanningPriority)
                    }
                    options={PRIORITY_OPTIONS}
                  />
                  {linkedWork && stage !== 'cancelled' && <small>Kept in step with its task</small>}
                </div>

                <div className="agents-run__actions">
                  {queued && (
                    <div
                      className="agents-run__order"
                      role="group"
                      aria-label={`Order of ${task.title}`}
                    >
                      <IconButton
                        size="sm"
                        icon={ArrowUpToLine}
                        label={`Move ${task.title} to the front of the queue`}
                        disabled={harnessBusy || queuePosition === 0}
                        onClick={() => void moveHarnessTaskToEdge(task.id, 'top')}
                      />
                      <IconButton
                        size="sm"
                        icon={ArrowUp}
                        label={`Move ${task.title} earlier`}
                        disabled={harnessBusy || queuePosition === 0}
                        onClick={() => void nudgeHarnessTask(task.id, -1)}
                      />
                      <IconButton
                        size="sm"
                        icon={ArrowDown}
                        label={`Move ${task.title} later`}
                        disabled={harnessBusy || last}
                        onClick={() => void nudgeHarnessTask(task.id, 1)}
                      />
                      <IconButton
                        size="sm"
                        icon={ArrowDownToLine}
                        label={`Move ${task.title} to the back of the queue`}
                        disabled={harnessBusy || last}
                        onClick={() => void moveHarnessTaskToEdge(task.id, 'bottom')}
                      />
                    </div>
                  )}
                  {first && (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={Play}
                      disabled={harnessBusy || workspaceSlotsFull}
                      title={
                        workspaceSlotsFull
                          ? slotsFullReason
                          : 'Starts a connected agent run for this task.'
                      }
                      onClick={() => void startSandboxedSession()}
                    >
                      Start this task
                    </Button>
                  )}
                  {stage === 'starting' && session && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void resumeSessionPrompt(session)}
                    >
                      Show prompt again
                    </Button>
                  )}
                  {/* Reviewing a finished run was the only way in; the reader
                      needs it most while the agent is still working. */}
                  {session && openSessionTranscript && stage !== 'cancelled' && (
                    <Button
                      variant={running ? 'secondary' : 'ghost'}
                      size="sm"
                      icon={Eye}
                      title="Open the live transcript: every message, tool call and command from this agent."
                      onClick={() => openSessionTranscript(session.id)}
                    >
                      {running ? 'Watch live' : 'View transcript'}
                    </Button>
                  )}
                  {stage === 'complete' && session?.workspace && openSessionReview && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openSessionReview(session.id)}
                    >
                      Review changes
                    </Button>
                  )}
                  {menuEntries.length > 0 && (
                    <Menu
                      label={`More actions for ${task.title}`}
                      items={menuEntries}
                      placement="bottom-end"
                    />
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <EmptyState
          icon={Inbox}
          headingLevel={3}
          title={
            harnessState.taskQueue.length === 0
              ? 'The agent queue is empty'
              : hideCompleted && completedTaskCount === harnessState.taskQueue.length
                ? 'Nothing left to run'
                : 'No agent runs match your filters'
          }
          description={
            harnessState.taskQueue.length === 0
              ? 'Queue a Ready task from the Board, or add a one-off agent run below.'
              : hideCompleted && completedTaskCount === harnessState.taskQueue.length
                ? // Otherwise "nothing matches your filters" reads as a bug when
                  // the user set no filters and the queue is simply all done.
                  `${plural(completedTaskCount, 'completed agent run')} ` +
                  `${completedTaskCount === 1 ? 'is' : 'are'} hidden; ` +
                  'tick "Include completed" to see them.'
                : undefined
          }
        />
      )}

      <details className="agents-disclosure">
        <summary>Queue a one-off agent run</summary>
        <p>
          For unplanned work only. Create and prioritise project work as tasks on the board instead.
        </p>
        <div className="agents-form">
          <TextField
            label="Agent run title"
            value={taskTitle}
            onChange={(event) => setTaskTitle(event.target.value)}
            placeholder="What should the agent do?"
          />
          <TextArea
            label="Agent run details"
            rows={2}
            value={taskDetails}
            onChange={(event) => setTaskDetails(event.target.value)}
            placeholder="Scope, constraints, and expected result"
          />
          <Select
            label="Agent run priority"
            value={taskPriority}
            onChange={(event) => setTaskPriority(event.target.value as PlanningPriority)}
            options={PRIORITY_OPTIONS}
          />
          <Button
            variant="primary"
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
          </Button>
        </div>
      </details>
    </section>
  )
}
