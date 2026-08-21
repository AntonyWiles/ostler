import { useCallback, useState } from 'react'
import { useNexus } from '../context/NexusContext'
import type { WatchedProject } from '@shared/nexus-api'

export function useProjects() {
  const { projects, refreshProjects } = useNexus()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const addProject = useCallback(
    async (path: string, name: string) => {
      setLoading(true)
      setError(null)
      try {
        const result = await window.nexusAPI.addProject(path, name)
        if (result.ok) {
          await refreshProjects()
          return true
        } else {
          setError(result.error)
          return false
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
        return false
      } finally {
        setLoading(false)
      }
    },
    [refreshProjects]
  )

  const removeProject = useCallback(
    async (id: string) => {
      setLoading(true)
      setError(null)
      try {
        const result = await window.nexusAPI.removeProject(id)
        if (result.ok) {
          await refreshProjects()
          return true
        } else {
          setError(result.error)
          return false
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
        return false
      } finally {
        setLoading(false)
      }
    },
    [refreshProjects]
  )

  const updateProject = useCallback(
    async (id: string, options: Partial<WatchedProject>) => {
      setLoading(true)
      setError(null)
      try {
        const result = await window.nexusAPI.updateProject(id, options)
        if (result.ok) {
          await refreshProjects()
          return true
        } else {
          setError(result.error)
          return false
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
        return false
      } finally {
        setLoading(false)
      }
    },
    [refreshProjects]
  )

  return {
    projects,
    loading,
    error,
    addProject,
    removeProject,
    updateProject
  }
}
