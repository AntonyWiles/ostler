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
import { TaskQueueDialog } from './planning/TaskQueueDialog'
import { PortfolioView } from './planning/PortfolioView'
import { WorkItemContextMenu } from './planning/WorkItemContextMenu'
import { WorkItemDrawer } from './planning/WorkItemDrawer'
import './PlanningView.css'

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

  return (
    <div className="nexus-planning-view">
      <header className="nexus-planning-header">
        <div>
          <span className="nexus-planning-eyebrow">PROJECT MANAGEMENT</span>
          <h1>Planning</h1>
          <p>Shape outcomes into agent-ready work while keeping execution human-controlled.</p>
        </div>
        {projects.length > 0 && (
          <label className="nexus-planning-project-picker">
            <span>Project</span>
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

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
              <div>
                <strong>{selectedProject?.name}</strong>
                <span>
                  {ws.workItems.length} work items across {ws.milestones.length} milestones
                </span>
              </div>
            </div>
            <div className="nexus-planning-actions">
              <button
                className="btn btn-secondary nexus-planning-task-queue-open"
                onClick={() => setTaskQueueOpen(true)}
              >
                Open Task Queue…
              </button>
              <button
                className="btn btn-secondary btn-ai"
                disabled={nextTasks.nextTasksBusy}
                onClick={() => void nextTasks.generateNextTasks()}
              >
                {nextTasks.nextTasksBusy ? 'Generating…' : 'Suggest next tasks…'}
              </button>
              <button className="btn btn-secondary" onClick={() => ws.setCreateMode('goal')}>
                New goal…
              </button>
              <button className="btn btn-secondary" onClick={() => ws.setCreateMode('milestone')}>
                New milestone…
              </button>
              <button className="btn btn-primary" onClick={() => ws.openWorkItemCreate()}>
                + New work item…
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

          {ws.workspaceView !== 'milestones' &&
            ws.workspaceView !== 'decisions' &&
            (ws.goals.length > 0 || ws.milestones.length > 0) && <GoalsMilestonesPanel ws={ws} />}

          {ws.error && (
            <div className="nexus-planning-error" role="alert">
              {ws.error}
            </div>
          )}

          <div className="nexus-planning-view-switcher" role="tablist" aria-label="Planning view">
            <button
              role="tab"
              aria-selected={ws.workspaceView === 'portfolio'}
              className={ws.workspaceView === 'portfolio' ? 'active' : ''}
              onClick={() => ws.setWorkspaceView('portfolio')}
            >
              Portfolio
            </button>
            <button
              role="tab"
              aria-selected={ws.workspaceView === 'today'}
              className={ws.workspaceView === 'today' ? 'active' : ''}
              onClick={() => ws.setWorkspaceView('today')}
            >
              Today
            </button>
            <button
              role="tab"
              aria-selected={ws.workspaceView === 'board'}
              className={ws.workspaceView === 'board' ? 'active' : ''}
              onClick={() => ws.setWorkspaceView('board')}
            >
              Board
            </button>
            <button
              role="tab"
              aria-selected={ws.workspaceView === 'milestones'}
              className={ws.workspaceView === 'milestones' ? 'active' : ''}
              onClick={() => ws.setWorkspaceView('milestones')}
            >
              Milestones
            </button>
            <button
              role="tab"
              aria-selected={ws.workspaceView === 'decisions'}
              className={ws.workspaceView === 'decisions' ? 'active' : ''}
              onClick={() => ws.setWorkspaceView('decisions')}
            >
              Decisions
            </button>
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
    </div>
  )
}

function formatMetricDuration(milliseconds: number | null): string {
  return milliseconds === null ? '—' : `${Math.round(milliseconds / 86_400_000)}d`
}
