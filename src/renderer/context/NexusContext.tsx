import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  ReactNode
} from 'react'
import type { EstimateUnit, RendererProject, WatchEvent, WatcherStatus } from '@shared/nexus-api'
import { t } from '@shared/i18n'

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

  /**
   * Reads the project list. Only the very first load shows the loading state:
   * toggling it on a background refresh made the whole project view flash to
   * a bare "Loading..." screen.
   */
  const refreshProjects = useCallback(async () => {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:nexusContext.unknownError'))
    } finally {
      hasLoadedOnce.current = true
      setLoading(false)
    }
  }, [])

  const refreshWatcherStatus = useCallback(async () => {
    const statusRes = await window.nexusAPI.getWatcherStatus()
    if (statusRes.ok) setWatcherStatus(statusRes.value)
  }, [])

  const getProjectById = useCallback(
    (id: string) => {
      return projects.find((p) => p.id === id)
    },
    [projects]
  )

  useEffect(() => {
    void refreshProjects().then(() => refreshWatcherStatus())

    const cleanupWatchEvent = window.nexusAPI.onWatchEvent((event) => {
      setRecentEvents((prev) => [event, ...prev].slice(0, 100))
    })

    // Main pushes 'projects' for every change to the project list or a
    // project's config, and 'watcher' when the watcher's status moves. Every
    // other push (a harness poll, say) has nothing for this context, and
    // re-reading on each of them was most of the app's idle IPC traffic.
    const cleanupProjectState = window.nexusAPI.onProjectStateChange((update) => {
      if (update.field === 'projects') void refreshProjects()
      else if (update.field === 'watcher') void refreshWatcherStatus()
    })

    const cleanupNotification = window.nexusAPI.onNotification((notification) => {
      console.log('Notification:', notification)
    })

    return () => {
      cleanupWatchEvent()
      cleanupProjectState()
      cleanupNotification()
    }
  }, [refreshProjects, refreshWatcherStatus])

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

/**
 * How a project counts estimates (D22): points unless it chose hours.
 * Outside a NexusProvider (a component rendered on its own) it is points.
 */
export function useProjectEstimateUnit(projectId: string): EstimateUnit {
  const context = useContext(NexusContext)
  return context?.getProjectById(projectId)?.estimateUnit ?? 'points'
}

/** The project's GitHub repository (`owner/repo`), or '' (R4.4). Tolerates no provider, like the estimate unit. */
export function useProjectGithubRepository(projectId: string): string {
  const context = useContext(NexusContext)
  return context?.getProjectById(projectId)?.githubRepository ?? ''
}
