import React from 'react'
import { format } from 'date-fns'
import { WatchEvent, WatchedProject } from '@shared/nexus-api'

interface ActivityPanelProps {
  project: WatchedProject
  activities: WatchEvent[]
}

export function ActivityPanel({ project, activities }: ActivityPanelProps) {
  return (
    <>
      <div className="nexus-project-detail-card">
        <h2>Project Statistics</h2>
        <div className="nexus-project-detail-stats">
          <div className="nexus-project-detail-stat-box">
            <span className="label">Events (Recent)</span>
            <span className="value">{activities.length}</span>
          </div>
          <div className="nexus-project-detail-stat-box">
            <span className="label">Watcher Status</span>
            <span className="value status-active">{project.enabled ? 'Active' : 'Paused'}</span>
          </div>
        </div>

        <div className="nexus-project-detail-category-stats">
          <h3>Events by Category</h3>
          <table className="nexus-project-detail-table">
            <tbody>
              <tr>
                <td>Source</td>
                <td>{activities.filter((a) => a.category === 'source').length}</td>
              </tr>
              <tr>
                <td>Config</td>
                <td>{activities.filter((a) => a.category === 'config').length}</td>
              </tr>
              <tr>
                <td>Documentation</td>
                <td>{activities.filter((a) => a.category === 'documentation').length}</td>
              </tr>
              <tr>
                <td>Build</td>
                <td>{activities.filter((a) => a.category === 'build').length}</td>
              </tr>
              <tr>
                <td>Other</td>
                <td>
                  {
                    activities.filter(
                      (a) => !['source', 'config', 'documentation', 'build'].includes(a.category)
                    ).length
                  }
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="nexus-project-detail-card">
        <h2>Recent File Activity</h2>
        {activities.length > 0 ? (
          <div className="nexus-project-detail-activity-feed">
            {activities.map((a, i) => (
              <div key={a.id || i} className="nexus-project-detail-activity-item">
                <div className={`nexus-project-detail-activity-icon type-${a.type}`}></div>
                <div className="nexus-project-detail-activity-content">
                  <div className="nexus-project-detail-activity-path" title={a.relativePath}>
                    {a.relativePath}
                  </div>
                  <div className="nexus-project-detail-activity-meta">
                    <span className="nexus-project-detail-activity-type">{a.type}</span>
                    <span className="nexus-project-detail-activity-time">
                      {format(new Date(a.timestamp), 'HH:mm:ss')}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="nexus-project-detail-empty">No recent activity.</p>
        )}
      </div>
    </>
  )
}
