import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../context/NexusContext'
import { useFeatures } from '../navigation/features'

/** Agent sessions running now, per project, while agents are on. */
export interface AgentActivity {
  running: number
  byProject: Record<string, number>
}

const NONE: AgentActivity = { running: 0, byProject: {} }
const AgentActivityContext = createContext<AgentActivity>(NONE)

/**
 * Counts running agent sessions across projects for the sidebar's Agents
 * entry and the status bar. Read on start, then again (coalesced) whenever
 * main pushes a harness change. Nothing is read while agents are off.
 */
export function AgentActivityProvider({ children }: { children: ReactNode }) {
  const { projects } = useNexus()
  const { agents } = useFeatures()
  const [activity, setActivity] = useState<AgentActivity>(NONE)

  useEffect(() => {
    if (!agents) {
      setActivity(NONE)
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const withFolder = projects.filter((project) => projectFolder(project) !== null)
    const load = async () => {
      const counts = await Promise.all(
        withFolder.map(async (project) => {
          const result = await window.nexusAPI.getHarnessState(project.id)
          return [project.id, result.ok ? result.value.activeSessions.length : 0] as const
        })
      )
      if (cancelled) return
      const byProject = Object.fromEntries(counts)
      setActivity({
        running: counts.reduce((sum, [, count]) => sum + count, 0),
        byProject
      })
    }
    void load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.field !== 'harness') return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void load(), 500)
    })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [projects, agents])

  return <AgentActivityContext.Provider value={activity}>{children}</AgentActivityContext.Provider>
}

export function useAgentActivity(): AgentActivity {
  return useContext(AgentActivityContext)
}
