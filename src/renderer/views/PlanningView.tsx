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
import { PortfolioView } from './planning/PortfolioView'
import { WorkItemContextMenu } from './planning/WorkItemContextMenu'
import { WorkItemDrawer } from './planning/WorkItemDrawer'
import './PlanningView.css'

/** Left-to-right, matching the view switcher; the 1-5 shortcuts index into it. */
const PLANNING_VIEWS = ['portfolio', 'today', 'board', 'milestones', 'decisions'] as const
type PlanningWorkspaceView = (typeof PLANNING_VIEWS)[number]

/** True when a keystroke belongs to whatever the user is typing into. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}

export function PlanningView() {
  const { projects } = useNexus()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [projectId, setProjectId] = useState(() => searchParams.get('project') ?? '')
  const [taskQueueOpen, setTaskQueueOpen] = useState(false)

  useEffect(() => {
    if (!projectId && projects.length > 0) setProjectId(projects[0].id)
    if (projectId && !projects.some((project) => project.id === projectId)) {
      setProjectId(projects[0]?.id ?? '')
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
          <div className="nexus-planning-empty-mark">◇</div>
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
                  `${ws.queueSummary.queued} queued · ${ws.queueSummary.review} awaiting review · ` +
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

          {/* Goals and milestones are orientation, not work. Board is the work
              surface, so the panel would cost ~170px above the columns, and
              Portfolio is cross-project, where one project's goals mislead. */}
          {ws.workspaceView === 'today' && (ws.goals.length > 0 || ws.milestones.length > 0) && (
            <GoalsMilestonesPanel ws={ws} />
          )}

          {ws.error && (
            <div className="nexus-planning-error" role="alert">
              {ws.error}
            </div>
          )}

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
                {view.charAt(0).toUpperCase() + view.slice(1)}
              </button>
            ))}
          </div>

          {ws.workspaceView === 'portfolio' ? (
            <PortfolioView projects={projects} />
          ) : ws.workspaceView === 'today' ? (
            <TodayView ws={ws} />
          ) : ws.workspaceView === 'milestones' ? (
            <MilestonesPortfolio ws={ws} />
          ) : ws.workspaceView === 'decisions' ? (
            <DecisionsPanel ws={ws} />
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
