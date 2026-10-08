import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useNexus } from '../context/NexusContext'
import { usePlanningWorkspace } from '../hooks/usePlanningWorkspace'
import { useAiNextTasks } from '../hooks/planning/useAiNextTasks'
import { AgentPlanWizard } from './planning/AgentPlanWizard'
import { AINextTasksModal } from './planning/AINextTasksModal'
import { AiBreakdownDialog } from './planning/AiBreakdownDialog'
import { AiDecisionDialog } from './planning/AiDecisionDialog'
import { BoardView } from './planning/BoardView'
import { CreateRecordModal } from './planning/CreateRecordModal'
import { DecisionsPanel } from './planning/DecisionsPanel'
import { GoalsMilestonesPanel } from './planning/GoalsMilestonesPanel'
import { MilestonesPortfolio } from './planning/MilestonesPortfolio'
import { TodayView } from './planning/TodayView'
import { LiveTranscriptModal } from './planning/LiveTranscriptModal'
import { TaskQueueDialog } from './planning/TaskQueueDialog'
import { SessionReviewModal } from './planning/SessionReviewModal'
import { PortfolioView } from './planning/PortfolioView'
import { WorkItemContextMenu } from './planning/WorkItemContextMenu'
import { WorkItemDrawer } from './planning/WorkItemDrawer'
import { ArchiveView } from './planning/ArchiveView'
import { isTypingTarget } from '../utils/dom'
import './PlanningView.css'
import { FolderKanban, Icon } from '../ui/icons'

/** Left-to-right, matching the view switcher; the number shortcuts index into it. */
const PLANNING_VIEWS = [
  'portfolio',
  'today',
  'board',
  'milestones',
  'decisions',
  'archive',
  'bin'
] as const
const VIEW_LABELS: Partial<Record<(typeof PLANNING_VIEWS)[number], string>> = {
  bin: 'Recycle bin'
}
type PlanningWorkspaceView = (typeof PLANNING_VIEWS)[number]

const LAST_PROJECT_KEY = 'nexus.planning.lastProject'

function readLastProjectId(): string {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY) ?? ''
  } catch {
    return '' // localStorage unavailable -- remembering is a convenience only
  }
}

function writeLastProjectId(id: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, id)
  } catch {
    // ignore -- see readLastProjectId
  }
}

export function PlanningView() {
  const { projects } = useNexus()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  // An explicit ?project= wins; otherwise reopen the project last selected here,
  // since this view unmounts whenever the user visits another page.
  const [projectId, setProjectId] = useState(
    () => searchParams.get('project') ?? readLastProjectId()
  )
  const [taskQueueOpen, setTaskQueueOpen] = useState(false)

  useEffect(() => {
    // Projects arrive asynchronously; with none loaded yet, a remembered id
    // is not stale, just not verifiable, so leave it alone.
    if (projects.length === 0) return
    if (!projectId || !projects.some((project) => project.id === projectId)) {
      setProjectId(projects[0].id)
    }
  }, [projectId, projects])

  useEffect(() => {
    if (projectId && projects.some((project) => project.id === projectId)) {
      writeLastProjectId(projectId)
    }
  }, [projectId, projects])

  const ws = usePlanningWorkspace(projectId, navigate)
  const nextTasks = useAiNextTasks(projectId, () => ws.loadPlanning())
  const selectedProject = projects.find((project) => project.id === projectId)

  // ?view= and ?item= are how the command palette lands somewhere specific.
  // The item link waits for the project's work items to arrive, then opens the
  // drawer once -- requestedItemId is cleared so reopening stays a user action.
  const requestedView = searchParams.get('view')
  const requestedItemId = searchParams.get('item')
  const [openedItemId, setOpenedItemId] = useState<string | null>(null)

  useEffect(() => {
    if (!requestedView) return
    if (PLANNING_VIEWS.includes(requestedView as PlanningWorkspaceView)) {
      ws.setWorkspaceView(requestedView as PlanningWorkspaceView)
    }
  }, [requestedView])

  useEffect(() => {
    if (!requestedItemId || openedItemId === requestedItemId) return
    const item = ws.workItems.find((candidate) => candidate.id === requestedItemId)
    if (!item) return
    setOpenedItemId(requestedItemId)
    ws.openWorkItem(item)
  }, [requestedItemId, openedItemId, ws.workItems])

  // ?agentPlan=<goalId>&sources=<ids> is how the Library's "Plan work from
  // these" hands its selection to the wizard. Opened once per request.
  const requestedPlanGoalId = searchParams.get('agentPlan')
  const requestedSources = searchParams.get('sources')
  const [openedPlanRequest, setOpenedPlanRequest] = useState<string | null>(null)

  useEffect(() => {
    if (!requestedPlanGoalId) return
    const request = `${requestedPlanGoalId}|${requestedSources ?? ''}`
    if (openedPlanRequest === request) return
    const goal = ws.goals.find((candidate) => candidate.id === requestedPlanGoalId)
    if (!goal) return
    setOpenedPlanRequest(request)
    ws.openAgentPlanWizard(goal, (requestedSources ?? '').split(',').filter(Boolean))
  }, [requestedPlanGoalId, requestedSources, openedPlanRequest, ws.goals])

  // 1-5 switch views, the way the tab row reads left to right. Ignored while a
  // text field or an overlay has focus, so typing "3" into a search box does
  // not throw the user onto another view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const index = Number(event.key)
      if (!Number.isInteger(index) || index < 1 || index > PLANNING_VIEWS.length) return
      if (isTypingTarget(event.target) || document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      ws.setWorkspaceView(PLANNING_VIEWS[index - 1])
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ws.setWorkspaceView])

  return (
    <div className="nexus-planning-view">
      {projects.length === 0 ? (
        <section className="nexus-planning-empty">
          <div className="nexus-planning-empty-mark">
            <Icon icon={FolderKanban} size="lg" />
          </div>
          <h2>Add a project to begin planning</h2>
          <p>Planning records are scoped to watched projects and stored in Nexus user data.</p>
        </section>
      ) : (
        <>
          <section className="nexus-planning-command-bar" aria-label="Planning actions">
            <div className="nexus-planning-context">
              <span
                className="nexus-planning-project-dot"
                style={{ background: selectedProject?.color }}
              />
              <select
                aria-label="Project"
                className="nexus-planning-project-select"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              <span className="nexus-planning-context-counts">
                {ws.workItems.length} items · {ws.milestones.length} milestones
              </span>
            </div>
            <div className="nexus-planning-actions">
              <button
                className={`btn btn-secondary nexus-planning-queue-status${
                  ws.queueSummary.running > 0 ? ' is-running' : ''
                }`}
                onClick={() => setTaskQueueOpen(true)}
                title={
                  `${ws.queueSummary.running} in progress · ${ws.queueSummary.starting} starting · ` +
                  `${ws.queueSummary.queued} queued · ${ws.queueSummary.waiting} waiting on dependencies · ` +
                  `${ws.queueSummary.review} awaiting review · ` +
                  `${ws.queueSummary.sessions} open session` +
                  `${ws.queueSummary.sessions === 1 ? '' : 's'} · ` +
                  `workspaces ${ws.queueSummary.capacity.used}/${ws.queueSummary.capacity.maximum}`
                }
              >
                <span className="nexus-planning-queue-dot" />
                {ws.queueSummary.running > 0
                  ? `${ws.queueSummary.running} running`
                  : ws.queueSummary.starting > 0
                    ? `${ws.queueSummary.starting} starting`
                    : 'Idle'}
                {ws.queueSummary.queued > 0 && (
                  <span className="nexus-planning-queue-count">
                    {ws.queueSummary.queued} queued
                  </span>
                )}
                {ws.queueSummary.review > 0 && (
                  <span className="nexus-planning-queue-count is-review">
                    {ws.queueSummary.review} to review
                  </span>
                )}
              </button>
              {/* The one switch that decides whether queued work starts by
                  itself, next to the queue it governs and visible from every
                  planning view -- not buried in project settings. */}
              <button
                className={`btn btn-secondary nexus-planning-autodispatch${
                  ws.autoDispatch?.enabled ? ' is-on' : ''
                }`}
                disabled={ws.busy || !ws.autoDispatch}
                aria-pressed={Boolean(ws.autoDispatch?.enabled)}
                title={
                  ws.autoDispatch?.enabled
                    ? ws.workspaceSlotsFull
                      ? `Auto-dispatch is on but every workspace slot is in use (${ws.queueSummary.capacity.used}/${ws.queueSummary.capacity.maximum}). Accept or discard a finished session to free one and the queue moves on its own.`
                      : `Auto-dispatch is on: queued work starts on its own, up to ${ws.autoDispatch.maxConcurrentEmbeddedSessions} embedded session${
                          ws.autoDispatch.maxConcurrentEmbeddedSessions === 1 ? '' : 's'
                        } at a time. Click to turn it off.`
                    : 'Auto-dispatch is off: queued work waits for you to press Start. Click to let Nexus start it automatically.'
                }
                onClick={() => void ws.setAutoDispatchEnabled(!ws.autoDispatch?.enabled)}
              >
                {ws.autoDispatch?.enabled ? '▶▶ Auto-dispatch on' : '⏸ Auto-dispatch off'}
                {/* Auto-dispatch on and nothing starting is almost always a
                    workspace slot held by a finished session nobody has
                    accepted. Say so here rather than leaving it looking
                    broken. */}
                {ws.autoDispatch?.enabled && ws.workspaceSlotsFull && (
                  <span className="nexus-planning-queue-count is-review">
                    waiting — workspaces {ws.queueSummary.capacity.used}/
                    {ws.queueSummary.capacity.maximum}
                  </span>
                )}
              </button>
              {ws.autoDispatch?.enabled && (
                <label
                  className="nexus-planning-autodispatch-concurrency"
                  title={`How many embedded agents may run at once (max 4, the number of workspace slots a project has). ${ws.queueSummary.running} running now, ${ws.queueSummary.capacity.used}/${ws.queueSummary.capacity.maximum} workspaces in use.`}
                >
                  <span>Agents</span>
                  <select
                    aria-label="Maximum embedded agents running in parallel"
                    value={ws.autoDispatch.maxConcurrentEmbeddedSessions}
                    disabled={ws.busy}
                    onChange={(event) =>
                      void ws.setAutoDispatchConcurrency(Number(event.target.value))
                    }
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
                      ? 'Ready work is queued for you as soon as it is ready. Click to queue by hand instead.'
                      : 'Queue Ready work automatically, including work whose dependencies are still open — it waits in the queue and starts on its own.'
                  }
                  onClick={() =>
                    void ws.setAutoQueueReadyWork(!ws.autoDispatch?.autoQueueReadyWork)
                  }
                >
                  {ws.autoDispatch.autoQueueReadyWork ? '↻ Auto-queue on' : '↻ Auto-queue off'}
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
                      .map(
                        (session) => `${session.title}${session.blocked ? ' (waiting on you)' : ''}`
                      )
                      .join('\n')
                  }
                >
                  <span className="status-dot status-dot-active" />
                  Watch agent
                  {ws.watchableSessions.length > 1 && (
                    <span className="nexus-planning-queue-count">
                      {ws.watchableSessions.length}
                    </span>
                  )}
                </button>
              )}
              <button
                className="btn btn-secondary btn-ai"
                disabled={nextTasks.nextTasksBusy}
                onClick={() => void nextTasks.generateNextTasks()}
              >
                {nextTasks.nextTasksBusy ? 'Generating…' : 'Suggest tasks…'}
              </button>
              <button className="btn btn-secondary" onClick={() => ws.setCreateMode('goal')}>
                + Goal
              </button>
              <button className="btn btn-secondary" onClick={() => ws.setCreateMode('milestone')}>
                + Milestone
              </button>
              <button className="btn btn-primary" onClick={() => ws.openWorkItemCreate()}>
                + Work item
              </button>
            </div>
          </section>

          <section className="nexus-planning-summary" aria-label="Planning and flow summary">
            <div>
              <span>Goals</span>
              <strong>{ws.goals.filter((goal) => goal.status === 'active').length}</strong>
            </div>
            <div>
              <span>Decisions</span>
              <strong>{ws.decisions.length}</strong>
            </div>
            <div>
              <span>Ready</span>
              <strong>{ws.itemsByStatus.get('ready')?.length ?? 0}</strong>
            </div>
            <div>
              <span>In progress</span>
              <strong>{ws.itemsByStatus.get('active')?.length ?? 0}</strong>
            </div>
            <div>
              <span>Needs attention</span>
              <strong>
                {(ws.itemsByStatus.get('blocked')?.length ?? 0) +
                  (ws.itemsByStatus.get('review')?.length ?? 0)}
              </strong>
            </div>
            {ws.projectMetrics && (
              <>
                <div>
                  <span>Completed</span>
                  <strong>{ws.projectMetrics.completedCount}</strong>
                </div>
                <div>
                  <span>Avg lead time</span>
                  <strong>{formatMetricDuration(ws.projectMetrics.averageLeadTimeMs)}</strong>
                </div>
                <div>
                  <span>Avg cycle time</span>
                  <strong>{formatMetricDuration(ws.projectMetrics.averageCycleTimeMs)}</strong>
                </div>
                <div>
                  <span>Queue age</span>
                  <strong>{formatMetricDuration(ws.projectMetrics.averageQueueAgeMs)}</strong>
                </div>
                <div>
                  <span>Blocked time</span>
                  <strong>{formatMetricDuration(ws.projectMetrics.totalBlockedTimeMs)}</strong>
                </div>
              </>
            )}
          </section>

          <div className="nexus-planning-view-switcher" role="tablist" aria-label="Planning view">
            {PLANNING_VIEWS.map((view, index) => (
              <button
                key={view}
                role="tab"
                aria-selected={ws.workspaceView === view}
                className={ws.workspaceView === view ? 'active' : ''}
                title={`${view} (${index + 1})`}
                onClick={() => ws.setWorkspaceView(view)}
              >
                {VIEW_LABELS[view] ?? view.charAt(0).toUpperCase() + view.slice(1)}
              </button>
            ))}
          </div>

          {/* Below the switcher, never above it: this panel only renders on
              Today, so putting it first made the tab row jump down when Today
              was selected and back up when it was not. */}
          {ws.workspaceView === 'today' && <GoalsMilestonesPanel ws={ws} />}

          {ws.error && (
            <div className="nexus-planning-error" role="alert">
              {ws.error}
            </div>
          )}

          {ws.workspaceView === 'portfolio' ? (
            <PortfolioView projects={projects} />
          ) : ws.workspaceView === 'today' ? (
            <TodayView ws={ws} />
          ) : ws.workspaceView === 'milestones' ? (
            <MilestonesPortfolio ws={ws} />
          ) : ws.workspaceView === 'decisions' ? (
            <DecisionsPanel ws={ws} />
          ) : ws.workspaceView === 'archive' || ws.workspaceView === 'bin' ? (
            <ArchiveView ws={ws} mode={ws.workspaceView} />
          ) : (
            <BoardView ws={ws} />
          )}
        </>
      )}

      <WorkItemContextMenu ws={ws} />
      <CreateRecordModal ws={ws} selectedProject={selectedProject} />
      <AiBreakdownDialog ws={ws} />
      <AiDecisionDialog ws={ws} />
      <AgentPlanWizard ws={ws} />
      <WorkItemDrawer ws={ws} />
      {nextTasks.nextTasksDraft && (
        <AINextTasksModal
          nextTasksDraft={nextTasks.nextTasksDraft}
          nextTaskReviews={nextTasks.nextTaskReviews}
          nextTasksBusy={nextTasks.nextTasksBusy}
          nextTasksError={nextTasks.nextTasksError}
          planningMilestones={ws.milestones}
          updateNextTaskReview={nextTasks.updateNextTaskReview}
          closeNextTasksDraft={nextTasks.closeNextTasksDraft}
          generateNextTasks={() => void nextTasks.generateNextTasks()}
          approveNextTasks={() => void nextTasks.approveNextTasks()}
          setNextTaskReviews={nextTasks.setNextTaskReviews}
        />
      )}
      {taskQueueOpen && (
        <TaskQueueDialog projectId={projectId} ws={ws} onClose={() => setTaskQueueOpen(false)} />
      )}
      {/* Opened from a board card parked in Review, so the accept/discard
          decision is reachable from the board itself rather than only from
          inside the harness dialog. */}
      {ws.reviewSessionId &&
        (() => {
          const session = [
            ...(ws.harnessState?.reviewSessions ?? []),
            ...(ws.harnessState?.activeSessions ?? [])
          ].find((candidate) => candidate.id === ws.reviewSessionId)
          if (!session) return null
          return (
            <SessionReviewModal
              id={projectId}
              session={session}
              harnessBusy={ws.busy}
              setHarnessError={ws.setError}
              openCodeWorkspace={(root) => {
                const params = new URLSearchParams({
                  tab: 'code',
                  rootLabel: root.label,
                  rootPath: root.path
                })
                navigate(`/project/${projectId}?${params.toString()}`)
              }}
              runHarnessAction={async (action) => {
                const result = await action()
                if (!result.ok) {
                  ws.setError(result.error || 'Harness action failed')
                  return false
                }
                await ws.loadPlanning()
                return true
              }}
              onClose={() => ws.setReviewSessionId(null)}
            />
          )
        })()}
      {ws.transcriptSessionId &&
        (() => {
          // Sessions the toolbar can offer, plus the ones only a card or the
          // harness dialog knows about (already finished, or awaiting review).
          const known = [
            ...(ws.harnessState?.activeSessions ?? []),
            ...(ws.harnessState?.reviewSessions ?? [])
          ]
          const session = known.find((candidate) => candidate.id === ws.transcriptSessionId)
          // The session ended and dropped out of state while its transcript was
          // open; closing beats holding an empty window open.
          if (!session) return null
          return (
            <LiveTranscriptModal
              projectId={projectId}
              session={session}
              // Only offer the switcher when this session is one of its own
              // options: a card can open an external or already-reviewed
              // session, which the toolbar list does not contain.
              sessions={
                ws.watchableSessions.some((candidate) => candidate.id === session.id)
                  ? ws.watchableSessions
                  : undefined
              }
              onSelectSession={ws.setTranscriptSessionId}
              onClose={() => ws.setTranscriptSessionId(null)}
            />
          )
        })()}
    </div>
  )
}

function formatMetricDuration(milliseconds: number | null): string {
  return milliseconds === null ? '—' : `${Math.round(milliseconds / 86_400_000)}d`
}
