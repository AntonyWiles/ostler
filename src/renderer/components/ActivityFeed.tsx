import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import { WatchEvent, WatchedProject, FileCategory } from '@shared/nexus-api'
import './ActivityFeed.css'

interface ActivityFeedProps {
  events: WatchEvent[]
  projects: WatchedProject[]
  maxItems?: number
}

const getEventIcon = (type: string) => {
  switch (type) {
    case 'add':
      return '➕'
    case 'change':
      return '✏️'
    case 'unlink':
      return '🗑️'
    case 'addDir':
      return '📂'
    case 'unlinkDir':
      return '🗂️'
    default:
      return '📄'
  }
}

const getCategoryColor = (category: FileCategory) => {
  switch (category) {
    case 'source':
      return 'var(--color-primary, #3b82f6)'
    case 'config':
      return 'var(--color-warning, #f59e0b)'
    case 'documentation':
      return 'var(--color-success, #10b981)'
    case 'build':
      return 'var(--color-error, #ef4444)'
    case 'media':
      return 'var(--color-info, #06b6d4)'
    default:
      return 'var(--color-text-muted, #94a3b8)'
  }
}

export const ActivityFeed: React.FC<ActivityFeedProps> = ({ events, projects, maxItems = 50 }) => {
  const displayEvents = events.slice(0, maxItems)

  if (displayEvents.length === 0) {
    return <div className="nexus-activity-feed empty">No recent activity</div>
  }

  return (
    <div className="nexus-activity-feed">
      {displayEvents.map((event, idx) => {
        const project = projects.find((p) => p.id === event.projectId)
        const projectName = project ? project.name : 'Unknown'
        const projectColor = project ? project.color : '#ccc'
        const fileName = event.relativePath.split(/[/|\\]/).pop() || event.relativePath

        return (
          <div
            key={`${event.id || event.projectId}-${event.relativePath}-${event.timestamp}-${idx}`}
            className="nexus-activity-item"
          >
            <div className="nexus-activity-time">
              {formatDistanceToNow(new Date(event.timestamp), { addSuffix: true })}
            </div>
            <div className="nexus-activity-project">
              <span className="dot" style={{ backgroundColor: projectColor }}></span>
              {projectName}
            </div>
            <div className="nexus-activity-icon" title={event.type}>
              {getEventIcon(event.type)}
            </div>
            <div className="nexus-activity-path" title={event.relativePath}>
              {fileName}
            </div>
            <div
              className="nexus-activity-category badge"
              style={{
                backgroundColor: `${getCategoryColor(event.category)}33`,
                color: getCategoryColor(event.category)
              }}
            >
              {event.category}
            </div>
          </div>
        )
      })}
    </div>
  )
}
