import React, { useEffect, useState } from 'react'
import {
  AINextTasksDraft,
  HarnessProjectState,
  HarnessSession,
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  WatchedProject
} from '@shared/nexus-api'
import { AgentTaskMenuState, NextTaskReviewItem, PROJECT_TASK_STATUSES } from '../types'
import { TaskRatingReflectionModal } from './TaskRatingReflectionModal'

interface ProjectTasksCardProps {
  id: string
  project: WatchedProject
  planningWorkItems: PlanningWorkItem[]
  setPlanningWorkItems: React.Dispatch<React.SetStateAction<PlanningWorkItem[]>>
  planningMilestones: PlanningMilestone[]
  harnessState: HarnessProjectState | null
  setHarnessState: React.Dispatch<React.SetStateAction<HarnessProjectState | null>>
  reviewSessions: HarnessSession[]
  planningLoadEpoch: React.MutableRefObject<number>
  loadProjectData: () => Promise<void>
  openPlanningTask: (task: PlanningWorkItem) => void
  updatePlanningTask: (
    task: PlanningWorkItem,
    updates: Parameters<typeof window.nexusAPI.updatePlanningWorkItem>[1]
  ) => Promise<PlanningWorkItem | null>
  queuePlanningTask: (task: PlanningWorkItem) => Promise<void>
  copyPlanningTaskHandoff: (task: PlanningWorkItem) => Promise<void>
  deletePlanningTask: (task: PlanningWorkItem) => Promise<void>
  canDeletePlanningTask: (task: PlanningWorkItem) => boolean
  hasAvailableHandoff: (task: PlanningWorkItem) => boolean
  projectedPlanningTaskStatus: (task: PlanningWorkItem) => PlanningWorkItemStatus
  setAgentTaskMenu: (menu: AgentTaskMenuState) => void
  setNextTasksDraft: (draft: AINextTasksDraft | null) => void
  setNextTaskReviews: (reviews: NextTaskReviewItem[]) => void
  setNextTasksBusy: (busy: boolean) => void
  setNextTasksError: (err: string | null) => void
  nextTasksBusy: boolean
  nextTasksDraft: AINextTasksDraft | null
  nextTasksError: string | null
  planningTaskBusy: boolean
  setPlanningTaskBusy: (busy: boolean) => void
  planningTaskError: string | null
  setPlanningTaskError: (err: string | null) => void
  planningTaskNotice: string | null
  setPlanningTaskNotice: (notice: string | null) => void
  navigate: (path: string) => void
}

export function ProjectTasksCard({
  id,
  project,
  planningWorkItems,
  setPlanningWorkItems,
  planningMilestones,
  harnessState,
  setHarnessState,
  reviewSessions,
  planningLoadEpoch,
  openPlanningTask,
  updatePlanningTask,
  queuePlanningTask,
  copyPlanningTaskHandoff,
  deletePlanningTask,
  canDeletePlanningTask,
  hasAvailableHandoff,
  projectedPlanningTaskStatus,
  setAgentTaskMenu,
  setNextTasksDraft,
  setNextTaskReviews,
  setNextTasksBusy,
  setNextTasksError,
  nextTasksBusy,
  nextTasksDraft,
  nextTasksError,
  planningTaskBusy,
  setPlanningTaskBusy,
  planningTaskError,
  setPlanningTaskError,
  planningTaskNotice,
  setPlanningTaskNotice,
  navigate
}: ProjectTasksCardProps) {
  const [planningTaskTitle, setPlanningTaskTitle] = useState('')
  const [planningTaskPriority, setPlanningTaskPriority] = useState<PlanningPriority>('medium')
  const [planningTaskStatus, setPlanningTaskStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [planningTaskMilestoneId, setPlanningTaskMilestoneId] = useState('')
  const [planningTaskAutoQueue, setPlanningTaskAutoQueue] = useState(false)
  const [planningTaskQuery, setPlanningTaskQuery] = useState('')
  const [planningTaskFilter, setPlanningTaskFilter] = useState<PlanningWorkItemStatus | 'all'>(
    'all'
  )
  const [starRatingsEnabled, setStarRatingsEnabled] = useState(true)
  const [collapsedTaskIds, setCollapsedTaskIds] = useState<Set<string>>(new Set())
  const [planningTaskRatingFilter, setPlanningTaskRatingFilter] = useState<number | 'all'>('all')
  const [planningTaskSortByRating, setPlanningTaskSortByRating] = useState(false)
  const [ratingReflectionTask, setRatingReflectionTask] = useState<PlanningWorkItem | null>(null)

  useEffect(() => {
    let cancelled = false
    window.nexusAPI.getConfig().then((result) => {
      if (!cancelled && result.ok)
        setStarRatingsEnabled(result.value.ui?.starRatingsEnabled ?? true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const rateTask = (task: PlanningWorkItem, rating: number) => {
    void updatePlanningTask(task, { rating })
    if (rating > 0 && rating <= 2) setRatingReflectionTask({ ...task, rating })
  }

  const clearTaskRating = (task: PlanningWorkItem) => {
    if (task.rating === 0) return
    void updatePlanningTask(task, { rating: 0 })
  }

  const createPlanningTask = async () => {
    if (!id || !planningTaskTitle.trim()) return
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    try {
      const result = await window.nexusAPI.createPlanningWorkItem(id, {
        title: planningTaskTitle,
        status: planningTaskStatus,
        priority: planningTaskPriority,
        milestoneId: planningTaskMilestoneId || null,
        autoQueue: planningTaskAutoQueue
      })
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) => [result.value, ...current])
      setPlanningTaskTitle('')
      setPlanningTaskAutoQueue(false)
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to create task')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const generateNextTasks = async () => {
    if (!id) return
    setNextTasksBusy(true)
    setNextTasksError(null)
    try {
      const result = await window.nexusAPI.generateAINextTasks(id)
      if (!result.ok) throw new Error(result.error)
      setNextTasksDraft(result.value)
      setNextTaskReviews(
        result.value.suggestions.map((suggestion, suggestionIndex) => ({
          suggestionIndex,
          included: true,
          title: suggestion.title,
          description: suggestion.description,
          priority: suggestion.priority,
          acceptanceCriteria: suggestion.acceptanceCriteria.join('\n'),
          milestoneId: '',
          status: 'backlog'
        }))
      )
    } catch (error) {
      setNextTasksError(
        error instanceof Error ? error.message : 'Failed to generate the next five tasks'
      )
    } finally {
      setNextTasksBusy(false)
    }
  }

  const queueBacklogTasks = async (tasks: PlanningWorkItem[]) => {
    const taskById = new Map(planningWorkItems.map((item) => [item.id, item]))
    const eligible = tasks.filter(
      (task) =>
        task.status === 'backlog' &&
        !task.linkedHarnessTaskId &&
        task.dependencyIds.every((dependencyId) => taskById.get(dependencyId)?.status === 'done')
    )
    const blocked = tasks.length - eligible.length
    if (eligible.length === 0) {
      setPlanningTaskError(
        blocked > 0
          ? 'Backlog tasks with incomplete dependencies cannot be queued yet.'
          : 'There are no unqueued backlog tasks to send to the agent queue.'
      )
      return
    }

    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    setPlanningTaskNotice(null)
    // Prevent an older list poll from replacing the successful batch result.
    planningLoadEpoch.current += 1
    const updated = new Map<string, PlanningWorkItem>()
    const failures: string[] = []
    try {
      for (const task of eligible) {
        const readyResult = await window.nexusAPI.updatePlanningWorkItem(task.id, {
          status: 'ready'
        })
        if (!readyResult.ok) {
          failures.push(`${task.title}: ${readyResult.error}`)
          continue
        }
        const queueResult = await window.nexusAPI.queuePlanningWorkItem(task.projectId, task.id)
        if (!queueResult.ok) {
          failures.push(`${task.title}: ${queueResult.error}`)
          updated.set(task.id, readyResult.value)
          continue
        }
        updated.set(task.id, queueResult.value.workItem)
      }
      if (updated.size > 0) {
        setPlanningWorkItems((current) => current.map((task) => updated.get(task.id) ?? task))
      }
      const harnessResult = await window.nexusAPI.getHarnessState(tasks[0].projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
      const queued = [...updated.values()].filter((task) => task.linkedHarnessTaskId).length
      setPlanningTaskNotice(
        `Queued ${queued} backlog ${queued === 1 ? 'task' : 'tasks'}${blocked ? `; ${blocked} blocked by dependencies` : ''}.`
      )
      if (failures.length > 0) {
        setPlanningTaskError(`Could not queue ${failures.length} task(s): ${failures.join(' ')}`)
      }
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to queue backlog tasks')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const reviewWorkspaceForTask = (task: PlanningWorkItem) => {
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    const session = [...reviewSessions, ...(harnessState?.activeSessions ?? [])].find(
      (candidate) => candidate.id === harnessTask?.claimedBy
    )
    if (!session) return
    document.getElementById(`harness-session-${session.id}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    })
  }

  const planningTasksByStatus = new Map(
    PROJECT_TASK_STATUSES.map(({ value }) => [
      value,
      planningWorkItems.filter((task) => projectedPlanningTaskStatus(task) === value).length
    ])
  )

  const filteredPlanningTasks = planningWorkItems
    .filter((task) => {
      const query = planningTaskQuery.trim().toLowerCase()
      return (
        (planningTaskFilter === 'all' ||
          projectedPlanningTaskStatus(task) === planningTaskFilter) &&
        (planningTaskRatingFilter === 'all' || task.rating === planningTaskRatingFilter) &&
        (!query ||
          task.title.toLowerCase().includes(query) ||
          task.description.toLowerCase().includes(query) ||
          task.labels.some((label) => label.toLowerCase().includes(query)))
      )
    })
    .sort((a, b) => (planningTaskSortByRating ? b.rating - a.rating : 0))

  // Group the already-filtered list into a tree: a task whose real parent got
  // filtered out (or has none) becomes an effective root, so the visible
  // hierarchy always stays consistent with the current filter/search.
  const filteredIds = new Set(filteredPlanningTasks.map((task) => task.id))
  const childrenByParent = new Map<string, PlanningWorkItem[]>()
  for (const task of filteredPlanningTasks) {
    if (task.parentWorkItemId && filteredIds.has(task.parentWorkItemId)) {
      const list = childrenByParent.get(task.parentWorkItemId) ?? []
      list.push(task)
      childrenByParent.set(task.parentWorkItemId, list)
    }
  }
  const rootPlanningTasks = filteredPlanningTasks.filter(
    (task) => !task.parentWorkItemId || !filteredIds.has(task.parentWorkItemId)
  )

  const toggleTaskCollapsed = (taskId: string) => {
    setCollapsedTaskIds((current) => {
      const next = new Set(current)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })
  }

  const eligibleBacklogTasks = filteredPlanningTasks.filter((task) => {
    if (task.status !== 'backlog' || task.linkedHarnessTaskId) return false
    return task.dependencyIds.every(
      (dependencyId) =>
        planningWorkItems.find((candidate) => candidate.id === dependencyId)?.status === 'done'
    )
  })

  const blockedBacklogTaskCount =
    planningTaskFilter === 'backlog'
      ? filteredPlanningTasks.length - eligibleBacklogTasks.length
      : 0

  const renderTask = (task: PlanningWorkItem, depth: number): React.ReactNode => {
    const status = projectedPlanningTaskStatus(task)
    const milestone = planningMilestones.find((candidate) => candidate.id === task.milestoneId)
    const dependenciesComplete = task.dependencyIds.every((dependencyId) => {
      const dependency = planningWorkItems.find((candidate) => candidate.id === dependencyId)
      return dependency ? projectedPlanningTaskStatus(dependency) === 'done' : false
    })
    const children = childrenByParent.get(task.id) ?? []
    const collapsed = collapsedTaskIds.has(task.id)
    return (
      <div key={task.id} className="nexus-project-task-branch">
        <article
          className={`nexus-project-task nexus-project-task--${status}`}
          style={depth > 0 ? { marginLeft: depth * 20 } : undefined}
          onContextMenu={(event) => {
            event.preventDefault()
            setAgentTaskMenu({
              kind: 'planning',
              id: task.id,
              x: event.clientX,
              y: event.clientY
            })
          }}
        >
          <div className="nexus-project-task-row">
            {children.length > 0 ? (
              <button
                type="button"
                className="nexus-plan-task-tree-toggle"
                aria-expanded={!collapsed}
                aria-label={
                  collapsed
                    ? `Expand subtasks of ${task.title}`
                    : `Collapse subtasks of ${task.title}`
                }
                onClick={() => toggleTaskCollapsed(task.id)}
              >
                {collapsed ? '▸' : '▾'}
              </button>
            ) : (
              depth > 0 && <span className="nexus-plan-task-tree-toggle-spacer" />
            )}
            <button
              type="button"
              className="nexus-project-task-main"
              onClick={() => openPlanningTask(task)}
            >
              <span className={`nexus-project-task-status nexus-project-task-status--${status}`}>
                {PROJECT_TASK_STATUSES.find((candidate) => candidate.value === status)?.label}
              </span>
              <span className="nexus-project-task-copy">
                <strong>{task.title}</strong>
                {task.description && <small>{task.description}</small>}
                <span>
                  {task.subtaskPhaseNumber != null
                    ? `Phase ${task.subtaskPhaseNumber}${task.subtaskPhaseName ? ` — ${task.subtaskPhaseName}` : ''} · `
                    : ''}
                  {task.priority} priority
                  {task.autoQueue ? ' · auto-continue' : ''}
                  {milestone ? ` · ${milestone.name}` : ''}
                  {task.dependencyIds.length > 0
                    ? ` · ${task.dependencyIds.length} dependencies`
                    : ''}
                </span>
              </span>
            </button>
          </div>
          <div className="nexus-project-task-actions">
            {starRatingsEnabled && (
              <div
                className="nexus-star-rating"
                role="radiogroup"
                aria-label={`Rate ${task.title}`}
                title={
                  task.rating > 0
                    ? `${task.rating} star${task.rating === 1 ? '' : 's'} — double-click or right-click a star to clear`
                    : 'Rate this task'
                }
              >
                {[5, 4, 3, 2, 1].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={
                      value <= task.rating ? 'nexus-star nexus-star--filled' : 'nexus-star'
                    }
                    aria-label={`Rate ${task.title} ${value} star${value === 1 ? '' : 's'}`}
                    onClick={() => rateTask(task, value)}
                    onDoubleClick={(event) => {
                      event.stopPropagation()
                      clearTaskRating(task)
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      clearTaskRating(task)
                    }}
                  >
                    ★
                  </button>
                ))}
              </div>
            )}
            <div className="nexus-agent-task-glyphs">
              {status === 'backlog' && !task.linkedHarnessTaskId && (
                <button
                  title="Mark ready"
                  aria-label={`Mark ${task.title} ready`}
                  onClick={() => void updatePlanningTask(task, { status: 'ready' })}
                >
                  ✓
                </button>
              )}
              <button
                title="Edit task"
                aria-label={`Edit ${task.title}`}
                onClick={() => openPlanningTask(task)}
              >
                ✎
              </button>
              {task.status === 'ready' && !task.linkedHarnessTaskId && dependenciesComplete && (
                <button
                  title="Queue for agent"
                  aria-label={`Queue ${task.title}`}
                  onClick={() => void queuePlanningTask(task)}
                >
                  ▶
                </button>
              )}
              {hasAvailableHandoff(task) && (
                <button
                  title="Copy prompt and token"
                  aria-label={`Copy agent handoff for ${task.title}`}
                  onClick={() => void copyPlanningTaskHandoff(task)}
                >
                  ⧉
                </button>
              )}
              <button
                title="More actions"
                aria-label={`More actions for ${task.title}`}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  setAgentTaskMenu({
                    kind: 'planning',
                    id: task.id,
                    x: rect.right,
                    y: rect.bottom
                  })
                }}
              >
                ⋯
              </button>
              {canDeletePlanningTask(task) && (
                <button
                  className="danger"
                  title="Delete task"
                  aria-label={`Delete ${task.title}`}
                  onClick={() => void deletePlanningTask(task)}
                >
                  ×
                </button>
              )}
            </div>
            <select
              aria-label={`Project task status ${task.title}`}
              value={status}
              disabled={planningTaskBusy || task.linkedHarnessTaskId !== null}
              onChange={(event) =>
                void updatePlanningTask(task, {
                  status: event.target.value as PlanningWorkItemStatus
                })
              }
            >
              {PROJECT_TASK_STATUSES.map((candidate) => (
                <option key={candidate.value} value={candidate.value}>
                  {candidate.label}
                </option>
              ))}
            </select>
            {task.status === 'ready' && !task.linkedHarnessTaskId && (
              <button
                type="button"
                disabled={planningTaskBusy || !dependenciesComplete}
                title={
                  dependenciesComplete
                    ? 'Create one linked harness task'
                    : 'Complete dependencies before queuing'
                }
                onClick={() => void queuePlanningTask(task)}
              >
                Queue for agent
              </button>
            )}
            {task.linkedHarnessTaskId && (
              <>
                {status === 'review' && (
                  <button
                    type="button"
                    onClick={() => reviewWorkspaceForTask(task)}
                    title="Review the finished agent workspace, then merge or discard it"
                  >
                    Review workspace
                  </button>
                )}
                <span className="nexus-project-task-linked">Linked to execution</span>
              </>
            )}
          </div>
        </article>
        {!collapsed && children.length > 0 && (
          <div className="nexus-project-task-children">
            {children.map((child) => renderTask(child, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="nexus-project-detail-card nexus-project-tasks">
      <section className="nexus-next-tasks-launch" aria-label="Nexus AI next task planner">
        <div>
          <span className="nexus-project-task-kicker">NEXUS AI PLANNER</span>
          <h2>Draft the next five tasks</h2>
          <p>
            Uses this project's Nexus planning, activity, Git, and agent-event database records.
            Review and edit everything before any project work is created.
          </p>
        </div>
        <button
          type="button"
          className="nexus-project-detail-btn-primary btn-ai"
          disabled={nextTasksBusy}
          onClick={() => void generateNextTasks()}
        >
          {nextTasksBusy && !nextTasksDraft ? 'Reading database...' : 'Draft next 5 tasks…'}
        </button>
      </section>
      {nextTasksError && !nextTasksDraft && (
        <div className="nexus-project-tasks-error" role="alert">
          {nextTasksError}
        </div>
      )}
      <details className="nexus-agent-task-creation">
        <summary>Add or generate project tasks</summary>
        <section className="nexus-project-task-create" aria-label="Create project task">
          <div>
            <span className="nexus-project-task-kicker">QUICK ADD</span>
            <h2>Add project work</h2>
          </div>
          <input
            value={planningTaskTitle}
            onChange={(event) => setPlanningTaskTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void createPlanningTask()
            }}
            placeholder="What needs to be done?"
            aria-label="Project task title"
          />
          <select
            aria-label="New project task status"
            value={planningTaskStatus}
            onChange={(event) =>
              setPlanningTaskStatus(event.target.value as PlanningWorkItemStatus)
            }
          >
            {PROJECT_TASK_STATUSES.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
          <select
            aria-label="New project task priority"
            value={planningTaskPriority}
            onChange={(event) => setPlanningTaskPriority(event.target.value as PlanningPriority)}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
          <select
            aria-label="New project task milestone"
            value={planningTaskMilestoneId}
            onChange={(event) => setPlanningTaskMilestoneId(event.target.value)}
          >
            <option value="">No milestone</option>
            {planningMilestones.map((milestone) => (
              <option key={milestone.id} value={milestone.id}>
                {milestone.name}
              </option>
            ))}
          </select>
          <label className="nexus-auto-queue-toggle">
            <input
              type="checkbox"
              checked={planningTaskAutoQueue}
              onChange={(event) => setPlanningTaskAutoQueue(event.target.checked)}
            />
            Continue current agent automatically
          </label>
          <button
            type="button"
            className="nexus-project-detail-btn-primary"
            disabled={planningTaskBusy || !planningTaskTitle.trim()}
            onClick={() => void createPlanningTask()}
          >
            Add task
          </button>
        </section>
      </details>

      {planningTaskError && (
        <div className="nexus-project-tasks-error" role="alert">
          {planningTaskError}
        </div>
      )}

      <div className="nexus-project-task-summary">
        {PROJECT_TASK_STATUSES.map((status) => (
          <button
            type="button"
            key={status.value}
            className={planningTaskFilter === status.value ? 'active' : ''}
            onClick={() =>
              setPlanningTaskFilter((current) => (current === status.value ? 'all' : status.value))
            }
          >
            <strong>{planningTasksByStatus.get(status.value) ?? 0}</strong>
            <span>{status.label}</span>
          </button>
        ))}
      </div>

      <div className="nexus-project-task-toolbar">
        <input
          value={planningTaskQuery}
          onChange={(event) => setPlanningTaskQuery(event.target.value)}
          placeholder="Search title, description, or label"
          aria-label="Search project tasks"
        />
        <span>
          {filteredPlanningTasks.length} of {planningWorkItems.length} tasks
        </span>
        {starRatingsEnabled && (
          <>
            <select
              aria-label="Filter project tasks by rating"
              value={planningTaskRatingFilter}
              onChange={(event) =>
                setPlanningTaskRatingFilter(
                  event.target.value === 'all' ? 'all' : Number(event.target.value)
                )
              }
            >
              <option value="all">Any rating</option>
              <option value="0">Unrated</option>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {'★'.repeat(value)} ({value})
                </option>
              ))}
            </select>
            <button
              type="button"
              className={planningTaskSortByRating ? 'active' : ''}
              onClick={() => setPlanningTaskSortByRating((current) => !current)}
              title="Sort tasks by star rating, highest first"
            >
              Sort by rating
            </button>
          </>
        )}
        {planningTaskFilter === 'backlog' && (
          <button
            type="button"
            className="nexus-project-task-queue-all"
            disabled={planningTaskBusy || eligibleBacklogTasks.length === 0}
            title={
              blockedBacklogTaskCount
                ? `${blockedBacklogTaskCount} task(s) have incomplete dependencies and will remain in backlog`
                : 'Move all displayed backlog tasks to Ready and queue them for agents'
            }
            onClick={() => void queueBacklogTasks(filteredPlanningTasks)}
          >
            {planningTaskBusy
              ? 'Queueing…'
              : `Queue ${eligibleBacklogTasks.length} backlog ${eligibleBacklogTasks.length === 1 ? 'task' : 'tasks'}`}
          </button>
        )}
        {(planningTaskQuery ||
          planningTaskFilter !== 'all' ||
          planningTaskRatingFilter !== 'all' ||
          planningTaskSortByRating) && (
          <button
            type="button"
            onClick={() => {
              setPlanningTaskQuery('')
              setPlanningTaskFilter('all')
              setPlanningTaskRatingFilter('all')
              setPlanningTaskSortByRating(false)
            }}
          >
            Clear
          </button>
        )}
        <button type="button" onClick={() => navigate(`/planning?project=${project.id}`)}>
          Open full planner
        </button>
      </div>
      {planningTaskNotice && (
        <p className="nexus-project-task-notice" role="status">
          {planningTaskNotice}
        </p>
      )}

      <div className="nexus-project-task-list" aria-label="Project task list">
        {rootPlanningTasks.map((task) => renderTask(task, 0))}
        {filteredPlanningTasks.length === 0 && (
          <div className="nexus-project-tasks-empty">
            {planningWorkItems.length === 0
              ? 'No project tasks yet. Add the first one above.'
              : 'No tasks match the current filters.'}
          </div>
        )}
      </div>
      {ratingReflectionTask && (
        <TaskRatingReflectionModal
          task={ratingReflectionTask}
          onSkip={() => setRatingReflectionTask(null)}
          onSave={(note) => {
            const current = planningWorkItems.find((task) => task.id === ratingReflectionTask.id)
            if (current) void updatePlanningTask(current, { ratingNote: note })
            setRatingReflectionTask(null)
          }}
        />
      )}
    </div>
  )
}
