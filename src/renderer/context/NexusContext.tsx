import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  ReactNode
} from 'react'
import type { WatchedProject, WatchEvent, WatcherStatus } from '@shared/nexus-api'

interface NexusContextValue {
  projects: WatchedProject[]
  recentEvents: WatchEvent[]
  watcherStatus: WatcherStatus | null
  loading: boolean
  error: string | null
  refreshProjects: () => Promise<void>
  getProjectById: (id: string) => WatchedProject | undefined
}

const NexusContext = createContext<NexusContextValue | undefined>(undefined)

export function NexusProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<WatchedProject[]>([])
  const [recentEvents, setRecentEvents] = useState<WatchEvent[]>([])
  const [watcherStatus, setWatcherStatus] = useState<WatcherStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshProjects = useCallback(async () => {
    setLoading(true)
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
