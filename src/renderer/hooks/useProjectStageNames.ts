import { useCallback, useEffect, useState } from 'react'
import {
  DEFAULT_PROJECT_STAGE_NAMES,
  normalizeProjectStageNames,
  type ProjectStageNames
} from '@shared/project-stages'

/**
 * The board of projects' column names (N5.3), as the person renamed them:
 * read from config, and again whenever main says a setting changed. `save`
 * stores the four names (display only: stage ids never change).
 */
export function useProjectStageNames(): {
  names: ProjectStageNames
  save: (names: ProjectStageNames) => Promise<string | null>
} {
  const [names, setNames] = useState<ProjectStageNames>(DEFAULT_PROJECT_STAGE_NAMES)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const result = await window.ostlerAPI.getConfig()
      if (!cancelled && result.ok) {
        setNames(normalizeProjectStageNames(result.value.ui?.projectStageNames))
      }
    }
    void load()
    const unsubscribe = window.ostlerAPI.onProjectStateChange((update) => {
      if (update.field === 'config') void load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])
  const save = useCallback(async (next: ProjectStageNames) => {
    const result = await window.ostlerAPI.updateConfig({ ui: { projectStageNames: next } })
    if (!result.ok) return result.error
    setNames(normalizeProjectStageNames(result.value.ui.projectStageNames))
    return null
  }, [])
  return { names, save }
}
