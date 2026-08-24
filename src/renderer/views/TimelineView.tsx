import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { FilterBar } from '../components/FilterBar'
import type {
  WatchedProject,
  FileCategory,
  FileChangeType,
  WatchEvent,
  NexusAPI
} from '@shared/nexus-api'
import './TimelineView.css'

declare global {
  interface Window {
    nexusAPI: NexusAPI
  }
}

export const TimelineView: React.FC = () => {
  const [projects, setProjects] = useState<WatchedProject[]>([])
  const [events, setEvents] = useState<WatchEvent[]>([])
  const [loading, setLoading] = useState<boolean>(true)

  // Filters
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<FileCategory | null>(null)
  const [selectedType, setSelectedType] = useState<FileChangeType | null>(null)
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Pagination
  const [offset, setOffset] = useState<number>(0)
  const LIMIT = 200

  useEffect(() => {
    window.nexusAPI.getProjects().then((res) => {
      if (res.ok) setProjects(res.value.filter((project) => project.enabled))
    })
  }, [])

  const fetchEvents = useCallback(
    async (isLoadMore: boolean = false) => {
      const currentOffset = isLoadMore ? offset : 0
      if (!isLoadMore) {
        setLoading(true)
      }

      const res = await window.nexusAPI.getRecentEvents({
        projectId: selectedProjectId || undefined,
        category: selectedCategory || undefined,
        type: selectedType || undefined,
        search: searchQuery || undefined,
        limit: LIMIT,
        offset: currentOffset
      })

      if (res.ok) {
        if (isLoadMore) {
          setEvents((prev) => [...prev, ...res.value])
        } else {
          setEvents(res.value)
        }
        setOffset(currentOffset + res.value.length)
      }
      setLoading(false)
    },
    [selectedProjectId, selectedCategory, selectedType, searchQuery, offset]
  )

  useEffect(() => {
    setOffset(0)
    fetchEvents(false)
  }, [selectedProjectId, selectedCategory, selectedType, searchQuery])

  useEffect(() => {
    const unsubscribe = window.nexusAPI.onWatchEvent((event) => {
      if (selectedProjectId && event.projectId !== selectedProjectId) return
      if (selectedCategory && event.category !== selectedCategory) return
      if (selectedType && event.type !== selectedType) return
      if (searchQuery && !event.relativePath.toLowerCase().includes(searchQuery.toLowerCase()))
        return

      setEvents((prev) => [event, ...prev])
      setOffset((prev) => prev + 1)
    })

    return () => unsubscribe()
  }, [selectedProjectId, selectedCategory, selectedType, searchQuery])

  const handleExport = async (format: 'json' | 'csv') => {
    const res = await window.nexusAPI.exportEvents({
      projectId: selectedProjectId || undefined,
      format
    })
    if (res.ok) {
      console.log('Exported successfully to:', res.value)
    }
  }

  const formatBytes = (bytes: number | null) => {
    if (bytes === null) return '-'
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
  }

  const groupedEvents = useMemo(() => {
    const groups: Record<string, WatchEvent[]> = {}
    events.forEach((event) => {
      const date = new Date(event.timestamp)
      const groupKey = `${date.toLocaleDateString()} ${date.getHours()}:00 - ${date.getHours() + 1}:00`
      if (!groups[groupKey]) groups[groupKey] = []
      groups[groupKey].push(event)
    })
    return groups
  }, [events])

  const getProjectInfo = (id: string) => {
    const p = projects.find((p) => p.id === id)
    return p || { name: 'Unknown', color: '#999' }
  }

  const getTypeIcon = (type: FileChangeType) => {
    switch (type) {
      case 'add':
        return '➕'
      case 'change':
        return '📝'
      case 'unlink':
        return '🗑️'
      case 'addDir':
        return '📁'
      case 'unlinkDir':
        return '📂'
      default:
        return '📄'
    }
  }

  return (
    <div className="nexus-timeline-container">
      <FilterBar
        projects={projects}
        selectedProjectId={selectedProjectId}
        selectedCategory={selectedCategory}
        selectedType={selectedType}
        searchQuery={searchQuery}
        onProjectChange={setSelectedProjectId}
        onCategoryChange={setSelectedCategory}
        onTypeChange={setSelectedType}
        onSearchChange={setSearchQuery}
        onClear={() => {
          setSelectedProjectId(null)
          setSelectedCategory(null)
          setSelectedType(null)
          setSearchQuery('')
        }}
      />

      <div className="nexus-timeline-stats">
        <span>
          Total Events: {events.length} {loading && '(Loading...)'}
        </span>
        <span>Events per minute: {events.length > 0 ? (events.length / 60).toFixed(1) : 0}</span>
      </div>

      <div className="nexus-timeline-main">
        {events.length === 0 && !loading ? (
          <div className="nexus-timeline-empty">
            <div className="nexus-timeline-spinner"></div>
            <div>No events recorded yet. Watching for changes...</div>
          </div>
        ) : (
          Object.entries(groupedEvents).map(([groupTime, groupEvents]) => (
            <div key={groupTime}>
              <div className="nexus-timeline-group-header">{groupTime}</div>
              {groupEvents.map((event) => {
                const project = getProjectInfo(event.projectId)
                return (
                  <div key={event.id} className="nexus-timeline-event">
                    <div className="nexus-timeline-time">
                      {new Date(event.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </div>
                    <div className="nexus-timeline-project-badge">
                      <div
                        className="nexus-timeline-project-dot"
                        style={{ backgroundColor: project.color }}
                      ></div>
                      {project.name}
                    </div>
                    <div className="nexus-timeline-icon">{getTypeIcon(event.type)}</div>
                    <div className="nexus-timeline-path">{event.relativePath}</div>
                    <div className="nexus-timeline-category">{event.category}</div>
                    <div className="nexus-timeline-size">{formatBytes(event.sizeBytes)}</div>
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>

      <div className="nexus-timeline-bottom">
        <button
          className="nexus-timeline-load-more"
          onClick={() => fetchEvents(true)}
          disabled={loading || events.length === 0}
        >
          Load More
        </button>
        <div>
          <select
            onChange={(e) => handleExport(e.target.value as 'json' | 'csv')}
            defaultValue=""
            style={{
              marginRight: 8,
              padding: '8px 12px',
              borderRadius: 4,
              background: '#333',
              color: '#fff',
              border: '1px solid #444'
            }}
          >
            <option value="" disabled>
              Export as...
            </option>
            <option value="json">Export JSON</option>
            <option value="csv">Export CSV</option>
          </select>
        </div>
      </div>
    </div>
  )
}
