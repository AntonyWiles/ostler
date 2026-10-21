import { useEffect, useState } from 'react'
import type { ProjectAutoDispatchConfig } from '@shared/ostler-api'
import type { AgentModelSettings } from '../hooks/planning/useAgentModelSettings'

/** A playbook for every project has no project default: only Settings' applies. */
const NO_PROJECT_DEFAULT: ProjectAutoDispatchConfig = {
  projectId: '',
  enabled: false,
  maxConcurrentEmbeddedSessions: 1,
  aiOverrideEnabled: false,
  defaultProvider: '',
  defaultModel: '',
  defaultEffort: '',
  autoArchiveDoneAfterDays: 0
}

/**
 * What a playbook's model is chosen from (N9.6b): Settings › Agents, and the
 * project's own default when the playbook belongs to one project (null: a
 * playbook for every project). Main checks the choice again on save.
 */
export function usePlaybookModelSettings(projectId: string | null): AgentModelSettings | null {
  const [settings, setSettings] = useState<AgentModelSettings | null>(null)
  useEffect(() => {
    let cancelled = false
    setSettings(null)
    void Promise.all([
      window.ostlerAPI.getConfig(),
      projectId ? window.ostlerAPI.getProjectAutoDispatchConfig(projectId) : null
    ]).then(([config, project]) => {
      if (cancelled || !config.ok) return
      if (project && !project.ok) return
      setSettings({ config: config.value, project: project ? project.value : NO_PROJECT_DEFAULT })
    })
    return () => {
      cancelled = true
    }
  }, [projectId])
  return settings
}
