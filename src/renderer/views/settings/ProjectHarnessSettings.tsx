import { useCallback, useEffect, useState } from 'react'
import type { HarnessProjectState, HarnessReport, RendererProject } from '@shared/nexus-api'
import { HarnessSettingsSection } from './HarnessSettingsSection'

interface ProjectHarnessSettingsProps {
  projects: RendererProject[]
  refreshProjects: () => void
}

/**
 * Per-project harness configuration, hosted in Settings rather than the project
 * view. These are setup knobs -- auto-dispatch, commit rules, tokens, reporting
 * -- not day-to-day work, so they no longer sit next to the execution queue.
 */
export function ProjectHarnessSettings({ projects, refreshProjects }: ProjectHarnessSettingsProps) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const [project, setProject] = useState<RendererProject | null>(null)
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null)
  const [harnessReport, setHarnessReport] = useState<HarnessReport | null>(null)
  const [harnessPort, setHarnessPort] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!projectId && projects.length > 0) setProjectId(projects[0].id)
    if (projectId && !projects.some((candidate) => candidate.id === projectId)) {
      setProjectId(projects[0]?.id ?? '')
    }
  }, [projectId, projects])

  const load = useCallback(async () => {
    if (!projectId) return
    setProject(projects.find((candidate) => candidate.id === projectId) ?? null)
    const [stateRes, reportRes, configRes] = await Promise.all([
      window.nexusAPI.getHarnessState(projectId),
      window.nexusAPI.getHarnessReport(projectId),
      window.nexusAPI.getConfig()
    ])
    if (stateRes.ok) setHarnessState(stateRes.value)
    if (reportRes.ok) setHarnessReport(reportRes.value)
    if (configRes.ok) setHarnessPort(configRes.value.harness.port)
  }, [projectId, projects])

  useEffect(() => {
    void load()
  }, [load])

  const runHarnessAction = async (
    action: () => Promise<{ ok: boolean; error?: string }>
  ): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error || 'Harness action failed')
        return false
      }
      await load()
      return true
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Harness action failed')
      return false
    } finally {
      setBusy(false)
    }
  }

  if (projects.length === 0) {
    return <p className="nexus-settings-hint">Add a project before configuring its harness.</p>
  }

  return (
    <div className="nexus-settings-project-harness">
      <div className="nexus-settings-form-group">
        <label htmlFor="nexus-harness-project">Project</label>
        <select
          id="nexus-harness-project"
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
        >
          {projects.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p className="nexus-planning-error" role="alert">
          {error}
        </p>
      )}

      {project && harnessState ? (
        <HarnessSettingsSection
          id={projectId}
          project={project}
          setProject={setProject}
          refreshProjects={refreshProjects}
          harnessState={harnessState}
          harnessReport={harnessReport}
          harnessPort={harnessPort}
          harnessBusy={busy}
          setHarnessBusy={setBusy}
          setHarnessError={setError}
          runHarnessAction={runHarnessAction}
        />
      ) : (
        <p className="nexus-settings-hint">Loading harness state…</p>
      )}
    </div>
  )
}
