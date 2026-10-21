import { useEffect, useState } from 'react'
import type { AgentModelConfig } from '@shared/agent-model'
import type { ProjectAutoDispatchConfig } from '@shared/ostler-api'

/** What a run's model is chosen and named from (D42): Settings, and this project's default. */
export interface AgentModelSettings {
  config: AgentModelConfig
  project: ProjectAutoDispatchConfig
}

/**
 * Settings › Agents and the project's own default, read once per project, for
 * the run model picker and the model a queue or run card names.
 */
export function useAgentModelSettings(projectId: string): AgentModelSettings | null {
  const [settings, setSettings] = useState<AgentModelSettings | null>(null)
  useEffect(() => {
    let cancelled = false
    setSettings(null)
    if (!projectId) return
    void Promise.all([
      window.ostlerAPI.getConfig(),
      window.ostlerAPI.getProjectAutoDispatchConfig(projectId)
    ]).then(([config, project]) => {
      if (cancelled || !config.ok || !project.ok) return
      setSettings({ config: config.value, project: project.value })
    })
    return () => {
      cancelled = true
    }
  }, [projectId])
  return settings
}
