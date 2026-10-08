import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AIProjectBrief, GitProjectState } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import type { ProjectViewProps } from '../../navigation/view-props'
import { settingsPath } from '../../navigation/paths'
import { TodayView } from '../planning/TodayView'
import { OverviewPanel, OverviewRightColumn } from '../project-detail/OverviewPanel'
import { useNexus } from '../../context/NexusContext'
import { InlineAlert } from '../../ui'
import '../ProjectDetailView.css'

/**
 * Overview: the metrics strip, then what needs the human (Today's panels:
 * needs a decision, questions, blockers, ready to run, active work and the
 * planning brief), then the project brief card, the AI summary and, when a
 * folder is linked, the drift and Git panels; the notes chat beside them.
 */
export function OverviewTab({ project, ws, features }: ProjectViewProps) {
  const navigate = useNavigate()
  const { refreshProjects } = useNexus()
  const { gitState, projectBrief, setProjectBrief } = useOverviewData(
    project.id,
    features.hasFolder
  )

  return (
    <div className="nexus-workspace-stack">
      <MetricsStrip ws={ws} />
      {!features.hasFolder && (
        <InlineAlert
          tone="info"
          title="Software project?"
          action={{ label: 'Link a folder…', onClick: () => navigate(settingsPath('projects')) }}
        >
          Link its folder to browse files and Git activity here, and to hand tasks to agents.
        </InlineAlert>
      )}
      <TodayView ws={ws} />
      <div className="nexus-project-detail-grid nexus-project-detail-grid--overview">
        <div className="nexus-project-detail-column">
          <OverviewPanel
            id={project.id}
            projectBrief={projectBrief}
            setProjectBrief={setProjectBrief}
            gitState={gitState}
            recentCommits={gitState?.recentCommits ?? []}
            hasFolder={features.hasFolder}
          />
        </div>
        <div className="nexus-project-detail-column">
          <OverviewRightColumn project={project} refreshProjects={() => void refreshProjects()} />
        </div>
      </div>
    </div>
  )
}

/** The Git state (folder only) and the latest AI summary, kept current by pushes. */
function useOverviewData(projectId: string, hasFolder: boolean) {
  const [gitState, setGitState] = useState<GitProjectState | null>(null)
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)

  useEffect(() => {
    let active = true
    setGitState(null)
    const loadGit = async () => {
      if (!hasFolder) return
      const result = await window.nexusAPI.getGitState(projectId)
      if (active && result.ok) setGitState(result.value)
    }
    void loadGit()
    void window.nexusAPI.getAIProjectBrief(projectId).then((result) => {
      if (active && result.ok) setProjectBrief(result.value)
    })
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.projectId === projectId && update.field === 'git') void loadGit()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [projectId, hasFolder])

  return { gitState, projectBrief, setProjectBrief }
}

/** Counts across the project's planning and flow. */
function MetricsStrip({ ws }: { ws: PlanningWorkspace }) {
  return (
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
  )
}

function formatMetricDuration(milliseconds: number | null): string {
  return milliseconds === null ? '—' : `${Math.round(milliseconds / 86_400_000)}d`
}
