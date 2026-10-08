import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { RendererProject } from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import { homePath, parseAppPath } from '../navigation/paths'
import { ProjectRemovalWizard } from '../views/settings/ProjectRemovalWizard'
import { ProjectColorPicker } from './ProjectColorPicker'
import { ProjectSettingsDialog } from './ProjectSettingsDialog'
import { SaveTemplateDialog } from './SaveTemplateDialog'
import { useImportDialog } from './import/useImportDialog'
import { Button, Checkbox, Dialog, TextField, useToast, type MenuItem } from '../ui'
import {
  Archive,
  Download,
  FileInput,
  FolderOutput,
  LayoutTemplate,
  Palette,
  Pencil,
  Settings,
  Trash2
} from '../ui/icons'

export type ProjectAction =
  | 'rename'
  | 'colour'
  | 'settings'
  | 'template'
  | 'import'
  | 'exportProject'
  | 'exportTasks'
  | 'archive'
  | 'remove'

/**
 * The project actions the sidebar's context menu and the workspace's More
 * menu offer, with the dialogs they open. One implementation for both.
 */
export function useProjectActions(): {
  items: (project: RendererProject, actions?: readonly ProjectAction[]) => MenuItem[]
  dialogs: ReactNode
} {
  const navigate = useNavigate()
  const location = useLocation()
  const { refreshProjects } = useNexus()
  const { toast, toastUndo } = useToast()
  const [renaming, setRenaming] = useState<RendererProject | null>(null)
  const [colouring, setColouring] = useState<RendererProject | null>(null)
  const [removing, setRemoving] = useState<RendererProject | null>(null)
  const [configuring, setConfiguring] = useState<RendererProject | null>(null)
  const [templating, setTemplating] = useState<RendererProject | null>(null)
  const [exporting, setExporting] = useState<RendererProject | null>(null)
  const importer = useImportDialog()

  const leaveIfOpen = (project: RendererProject) => {
    const here = parseAppPath(location.pathname)
    if (here && 'projectId' in here && here.projectId === project.id) navigate(homePath())
  }

  // Archiving hides the project everywhere but Settings › Projects, where it
  // can be turned back on; so it happens at once and offers undo.
  const archive = async (project: RendererProject) => {
    const result = await window.nexusAPI.updateProject(project.id, { enabled: false })
    if (!result.ok) {
      toast({ title: `Couldn't archive ${project.name}`, body: result.error, tone: 'danger' })
      return
    }
    leaveIfOpen(project)
    await refreshProjects()
    toastUndo(`${project.name} archived`, async () => {
      await window.nexusAPI.updateProject(project.id, { enabled: true })
      await refreshProjects()
    })
  }

  // Every task, every column, as CSV (P6.1); the List exports its own view.
  const exportTasks = async (project: RendererProject) => {
    const result = await window.nexusAPI.exportTasksCsv(project.id, {
      fileName: `${project.name} tasks`
    })
    if (!result.ok)
      toast({ title: "Couldn't export the tasks", body: result.error, tone: 'danger' })
    else if (result.value)
      toast({ title: `Exported the tasks of ${project.name}`, body: result.value, tone: 'success' })
  }

  const all: Record<ProjectAction, (project: RendererProject) => MenuItem> = {
    rename: (project) => ({ label: 'Rename…', icon: Pencil, onSelect: () => setRenaming(project) }),
    colour: (project) => ({
      label: 'Colour…',
      icon: Palette,
      onSelect: () => setColouring(project)
    }),
    settings: (project) => ({
      label: 'Project settings…',
      icon: Settings,
      onSelect: () => setConfiguring(project)
    }),
    template: (project) => ({
      label: 'Save as template…',
      icon: LayoutTemplate,
      onSelect: () => setTemplating(project)
    }),
    import: (project) => ({
      label: 'Import tasks…',
      icon: FileInput,
      onSelect: () => importer.open({ kind: 'project', projectId: project.id })
    }),
    exportProject: (project) => ({
      label: 'Export project…',
      icon: FolderOutput,
      onSelect: () => setExporting(project)
    }),
    exportTasks: (project) => ({
      label: 'Export all tasks',
      icon: Download,
      onSelect: () => void exportTasks(project)
    }),
    archive: (project) => ({
      label: 'Archive project',
      icon: Archive,
      onSelect: () => void archive(project)
    }),
    remove: (project) => ({
      label: 'Remove…',
      icon: Trash2,
      tone: 'danger',
      onSelect: () => setRemoving(project)
    })
  }

  const items = (
    project: RendererProject,
    actions: readonly ProjectAction[] = [
      'rename',
      'colour',
      'settings',
      'template',
      'archive',
      'remove'
    ]
  ) => actions.map((action) => all[action](project))

  const dialogs = (
    <>
      {configuring && (
        <ProjectSettingsDialog
          project={configuring}
          onClose={() => setConfiguring(null)}
          onChanged={() => void refreshProjects()}
        />
      )}
      {templating && (
        <SaveTemplateDialog project={templating} onClose={() => setTemplating(null)} />
      )}
      {exporting && <ExportProjectDialog project={exporting} onClose={() => setExporting(null)} />}
      {importer.dialog}
      {renaming && (
        <RenameProjectDialog
          project={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => void refreshProjects()}
        />
      )}
      {colouring && (
        <ProjectColourDialog
          project={colouring}
          onClose={() => setColouring(null)}
          onSaved={() => void refreshProjects()}
        />
      )}
      {removing && (
        <ProjectRemovalWizard
          project={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            toast({
              title: `Removed ${removing.name}`,
              body: "Your project's files weren't touched.",
              tone: 'success'
            })
            leaveIfOpen(removing)
            void refreshProjects()
          }}
        />
      )}
    </>
  )

  return { items, dialogs }
}

/** Renames a project. Also used by the workspace header's inline rename. */
export async function renameProject(
  project: RendererProject,
  name: string
): Promise<string | null> {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a name.'
  if (trimmed === project.name) return null
  const result = await window.nexusAPI.updateProject(project.id, { name: trimmed })
  return result.ok ? null : result.error
}

function RenameProjectDialog({
  project,
  onClose,
  onSaved
}: {
  project: RendererProject
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(project.name)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    const problem = await renameProject(project, name)
    setBusy(false)
    if (problem) {
      setError(problem)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <Dialog
      open
      size="sm"
      title={`Rename ${project.name}`}
      onClose={onClose}
      canDismiss={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Rename project
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextField
          label="Project name"
          value={name}
          maxLength={80}
          error={error ?? undefined}
          onChange={(event) => {
            setName(event.target.value)
            setError(null)
          }}
          data-autofocus
        />
      </form>
    </Dialog>
  )
}

function ProjectColourDialog({
  project,
  onClose,
  onSaved
}: {
  project: RendererProject
  onClose: () => void
  onSaved: () => void
}) {
  const [colors, setColors] = useState<string[]>([])
  const [color, setColor] = useState(project.color)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getNewProjectDefaults().then((result) => {
      if (result.ok) setColors(result.value.colors)
    })
  }, [])

  const save = async () => {
    const result = await window.nexusAPI.updateProject(project.id, { color })
    if (!result.ok) {
      setError(result.error)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <Dialog
      open
      size="sm"
      title={`Colour for ${project.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save colour
          </Button>
        </>
      }
    >
      <ProjectColorPicker
        colors={colors}
        value={color}
        onChange={setColor}
        name={`project-colour-${project.id}`}
      />
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}

/**
 * "Export project…" (P6.1): a `<project>.nexus-project` folder holding
 * `project.json` and the Library's files, which imports back as a new
 * project. Comments travel if chosen.
 */
function ExportProjectDialog({
  project,
  onClose
}: {
  project: RendererProject
  onClose: () => void
}) {
  const { toast } = useToast()
  const [comments, setComments] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    const result = await window.nexusAPI.exportProject(project.id, { comments })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.value) return
    toast({ title: `Exported ${project.name}`, body: result.value, tone: 'success' })
    onClose()
  }

  return (
    <Dialog
      open
      size="sm"
      title={`Export ${project.name}`}
      description="A folder you can keep, share or import on another computer."
      onClose={onClose}
      canDismiss={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Choose where…
          </Button>
        </>
      }
    >
      <p>
        Tasks, milestones, goals, labels, people, decisions and the Library, with its files. Agent
        history and settings stay here.
      </p>
      <Checkbox
        label="Include comments"
        checked={comments}
        onChange={(event) => setComments(event.target.checked)}
        data-autofocus
      />
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
