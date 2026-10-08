import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  ReactNode
} from 'react'
import type { RendererProject, WatchEvent, WatcherStatus } from '@shared/nexus-api'

interface NexusContextValue {
  projects: RendererProject[]
  recentEvents: WatchEvent[]
  watcherStatus: WatcherStatus | null
  loading: boolean
  error: string | null
  refreshProjects: () => Promise<void>
  getProjectById: (id: string) => RendererProject | undefined
}

const NexusContext = createContext<NexusContextValue | undefined>(undefined)

export function NexusProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<RendererProject[]>([])
  const [recentEvents, setRecentEvents] = useState<WatchEvent[]>([])
  const [watcherStatus, setWatcherStatus] = useState<WatcherStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const hasLoadedOnce = useRef(false)

  const refreshProjects = useCallback(async () => {
    // Only show the loading state for the very first load. Later calls
    // (from the poll-driven onProjectStateChange listener) happen silently
    // in the background - toggling this back to true made the whole
    // project view flash to a bare "Loading..." screen on every refresh,
    // even while the project was completely idle.
    if (!hasLoadedOnce.current) setLoading(true)
    try {
      const res = await window.nexusAPI.getProjects()
      if (res.ok) {
        // Settings obtains the full configuration separately so disabled
        // projects remain manageable there, but every operational surface
        // receives active projects only.
        setProjects(res.value.filter((project) => project.enabled))
        setError(null)
      } else {
        setError(res.error)
      }
      const statusRes = await window.nexusAPI.getWatcherStatus()
      if (statusRes.ok) {
        setWatcherStatus(statusRes.value)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      hasLoadedOnce.current = true
      setLoading(false)
    }
  }, [])

  const getProjectById = useCallback(
    (id: string) => {
      return projects.find((p) => p.id === id)
    },
    [projects]
  )

  useEffect(() => {
    refreshProjects()

    const cleanupWatchEvent = window.nexusAPI.onWatchEvent((event) => {
      setRecentEvents((prev) => [event, ...prev].slice(0, 100))
    })

    const cleanupProjectState = window.nexusAPI.onProjectStateChange((_state) => {
      refreshProjects()
    })

    const cleanupNotification = window.nexusAPI.onNotification((notification) => {
      console.log('Notification:', notification)
    })

    return () => {
      cleanupWatchEvent()
      cleanupProjectState()
      cleanupNotification()
    }
  }, [refreshProjects])

  return (
    <NexusContext.Provider
      value={{
        projects,
        recentEvents,
        watcherStatus,
        loading,
        error,
        refreshProjects,
        getProjectById
      }}
    >
      {children}
    </NexusContext.Provider>
  )
}

export function useNexus() {
  const context = useContext(NexusContext)
  if (context === undefined) {
    throw new Error('useNexus must be used within a NexusProvider')
  }
  return context
}
