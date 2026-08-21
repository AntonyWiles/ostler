import React from 'react'
import { WatchedProject, GitProjectState, HarnessProjectState } from '@shared/nexus-api'
import { StatusBadge } from './StatusBadge'
import './ProjectCard.css'

interface ProjectCardProps {
  project: WatchedProject
  gitState?: GitProjectState | null
  harnessState?: HarnessProjectState | null
  eventCount: number
  onClick: () => void
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  gitState,
  harnessState,
  eventCount,
  onClick
}) => {
  let status: 'healthy' | 'warning' | 'error' | 'unknown' = 'unknown'

  if (gitState) {
    if (gitState.workingTreeStatus.conflicted > 0) {
      status = 'error'
    } else if (gitState.workingTreeStatus.modified > 5) {
      status = 'warning'
    } else {
      status = 'healthy'
    }
  } else {
    status = 'healthy'
  }

  if (harnessState?.automation?.lastReportHealth === 'error') {
    status = 'error'
  } else if (harnessState?.automation?.lastReportHealth === 'warning' && status !== 'error') {
    status = 'warning'
  }

  const watcherActive = project.enabled

  return (
    <div
      className="nexus-project-card"
      onClick={onClick}
      style={{ borderLeftColor: project.color }}
    >
      <div className="nexus-project-card-header">
        <h3 className="nexus-project-card-title">{project.name}</h3>
        <div
          className={`nexus-project-card-status-dot ${watcherActive ? 'active' : 'inactive'}`}
          title={watcherActive ? 'Watcher Active' : 'Watcher Inactive'}
        />
      </div>

      <div className="nexus-project-card-body">
        <div className="nexus-project-card-info">
          <span className="nexus-project-card-label">Branch:</span>
          <span className="nexus-project-card-value">{gitState?.currentBranch || 'N/A'}</span>
        </div>

        <div className="nexus-project-card-info">
          <span className="nexus-project-card-label">Changes:</span>
          <span className="nexus-project-card-value">📄 {eventCount} changes</span>
        </div>

        {harnessState && harnessState.activeSessions.length > 0 && (
          <div className="nexus-project-card-info">
            <span className="nexus-project-card-label">Agents:</span>
            <span className="nexus-project-card-value">
              🤖 {harnessState.activeSessions.length} agents
            </span>
          </div>
        )}
      </div>

      <div className="nexus-project-card-footer">
        <StatusBadge status={status} />
        <div className="nexus-project-card-path" title={project.path}>
          {project.path}
        </div>
      </div>
    </div>
  )
}
