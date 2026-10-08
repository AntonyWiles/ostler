import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { RendererProject } from '@shared/nexus-api'
import { projectFolder } from '@shared/project-folder'
import { plural } from '@shared/plural'
import { useNexus } from '../../../context/NexusContext'
import { projectPath } from '../../../navigation/paths'
import { NewProjectWizard } from '../../../components/NewProjectWizard'
import { ProjectSettingsDialog } from '../../../components/ProjectSettingsDialog'
import { ProjectRemovalWizard } from '../ProjectRemovalWizard'
import { Badge, Button, EmptyState, useToast } from '../../../ui'
import { FolderKanban } from '../../../ui/icons'
import { SettingsGroup, useSettings } from '../settings-form'
import { TemplatesGroup } from './TemplatesGroup'

/** Settings › Projects: every project, archived ones too, and how to add one. */
export function ProjectsSection() {
  const { config, setConfig, markSaved, setError } = useSettings()
  const { refreshProjects } = useNexus()
  const navigate = useNavigate()
  const { toast, toastUndo } = useToast()
  const [creating, setCreating] = useState(false)
  const [configuring, setConfiguring] = useState<RendererProject | null>(null)
  const [removing, setRemoving] = useState<RendererProject | null>(null)
  const projects = config.projects

  const reload = async () => {
    const result = await window.nexusAPI.getConfig()
    if (result.ok) setConfig(result.value)
    await refreshProjects()
  }

  // Archiving is reversible from here, so it happens at once and offers undo.
  const setArchived = async (project: RendererProject, archived: boolean) => {
    const result = await window.nexusAPI.updateProject(project.id, { enabled: !archived })
    if (!result.ok) return setError(result.error)
    await reload()
    markSaved()
    if (archived) {
      toastUndo(`Archived ${project.name}`, async () => {
        await window.nexusAPI.updateProject(project.id, { enabled: true })
        await reload()
      })
    }
  }

  return (
    <>
      <SettingsGroup
        title="Your projects"
        description="Archived projects are hidden from the sidebar and Home until you restore them."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            New project…
          </Button>
        }
      >
        {projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No projects yet"
            description="A project holds your tasks, milestones, documents and decisions. Create one to begin."
            action={
              <Button variant="primary" onClick={() => setCreating(true)}>
                New project…
              </Button>
            }
          />
        ) : (
          <ul className="nexus-settings-project-list" aria-label="Projects">
            {projects.map((project) => {
              const folder = projectFolder(project)
              return (
                <li key={project.id} className="nexus-settings-project">
                  <span
                    className="nexus-settings-project-dot"
                    style={{ backgroundColor: project.color }}
                    aria-hidden="true"
                  />
                  <div className="nexus-settings-project-text">
                    <span className="nexus-settings-project-name">
                      {project.name}
                      {!project.enabled && <Badge>Archived</Badge>}
                    </span>
                    <span className="nexus-settings-project-folder" title={folder ?? undefined}>
                      {folder ?? 'No folder'}
                    </span>
                  </div>
                  <div className="nexus-settings-project-actions">
                    {project.enabled ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => navigate(projectPath(project.id))}
                      >
                        Open
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => setConfiguring(project)}
                      aria-label={`Settings for ${project.name}`}
                    >
                      Settings…
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void setArchived(project, project.enabled)}
                      aria-label={`${project.enabled ? 'Archive' : 'Restore'} ${project.name}`}
                    >
                      {project.enabled ? 'Archive' : 'Restore'}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setRemoving(project)}
                      aria-label={`Remove ${project.name}`}
                    >
                      Remove…
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </SettingsGroup>

      <TemplatesGroup />

      {creating && (
        <NewProjectWizard
          onClose={() => setCreating(false)}
          onCreated={() => void reload()}
          onOpen={(project) => {
            setCreating(false)
            navigate(projectPath(project.id))
          }}
        />
      )}

      {configuring && (
        <ProjectSettingsDialog
          project={configuring}
          onClose={() => setConfiguring(null)}
          onChanged={() => void reload()}
        />
      )}

      {removing && (
        <ProjectRemovalWizard
          project={removing}
          onClose={() => setRemoving(null)}
          onRemoved={(purge) => {
            const rows = purge.deletedRows.reduce((sum, entry) => sum + entry.rows, 0)
            toast({
              title: `Removed ${removing.name}`,
              body: `Deleted ${plural(rows, 'record')} and ${plural(purge.removedPaths.length, 'folder')} of ${removing.name}'s data. Your project's own files weren't touched.`,
              tone: 'success'
            })
            void reload()
          }}
        />
      )}
    </>
  )
}
