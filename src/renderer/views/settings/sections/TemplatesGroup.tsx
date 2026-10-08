import { useCallback, useEffect, useState } from 'react'
import type { ProjectTemplateSummary } from '@shared/nexus-api'
import { templateContents } from '../../../components/TemplatePicker'
import { TEMPLATE_ICON_GLYPHS } from '../../../components/template-icons'
import { Button, Dialog, EmptyState, Icon, TextField, useToast } from '../../../ui'
import { LayoutTemplate } from '../../../ui/icons'
import { SettingsGroup } from '../settings-form'

/**
 * Settings › Projects › Templates (P5.8): the templates saved from projects,
 * with rename, delete (at once, with undo) and "Export file…", and "Import
 * template…" to add one from a file (P6.1).
 */
export function TemplatesGroup() {
  const { toast, toastUndo } = useToast()
  const [templates, setTemplates] = useState<ProjectTemplateSummary[]>([])
  const [renaming, setRenaming] = useState<ProjectTemplateSummary | null>(null)

  const load = useCallback(async () => {
    const result = await window.nexusAPI.listProjectTemplates()
    if (result.ok) setTemplates(result.value.filter((template) => template.source === 'saved'))
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const remove = async (template: ProjectTemplateSummary) => {
    const result = await window.nexusAPI.deleteProjectTemplate(template.id)
    if (!result.ok) {
      toast({ title: `Couldn't delete ${template.name}`, body: result.error, tone: 'danger' })
      return
    }
    await load()
    toastUndo(`Deleted the template ${template.name}`, async () => {
      await window.nexusAPI.restoreProjectTemplate(template.id, result.value)
      await load()
    })
  }

  const importFile = async () => {
    const result = await window.nexusAPI.importTemplateFile()
    if (!result.ok) {
      toast({ title: "Couldn't import the template", body: result.error, tone: 'danger' })
    } else if (result.value) {
      await load()
      toast({ title: `Imported the template ${result.value.name}`, tone: 'success' })
    }
  }

  const exportFile = async (template: ProjectTemplateSummary) => {
    const result = await window.nexusAPI.exportProjectTemplateFile(template.id)
    if (!result.ok) {
      toast({ title: `Couldn't export ${template.name}`, body: result.error, tone: 'danger' })
    } else if (result.value) {
      toast({ title: `Exported ${template.name}`, body: result.value, tone: 'success' })
    }
  }

  return (
    <SettingsGroup
      title="Templates"
      description="Templates you saved from a project. Save one from a project's More menu; start a project from one in New project."
      actions={<Button onClick={() => void importFile()}>Import template…</Button>}
    >
      {templates.length === 0 ? (
        <EmptyState
          icon={LayoutTemplate}
          title="No saved templates"
          description="Open a project's More menu and choose Save as template… to reuse its plan."
        />
      ) : (
        <ul className="nexus-settings-project-list" aria-label="Templates">
          {templates.map((template) => (
            <li key={template.id} className="nexus-settings-project">
              <Icon icon={TEMPLATE_ICON_GLYPHS[template.icon]} />
              <div className="nexus-settings-project-text">
                <span className="nexus-settings-project-name">{template.name}</span>
                <span className="nexus-settings-project-folder">
                  {templateContents(template)}
                  {template.description ? ` · ${template.description}` : ''}
                </span>
              </div>
              <div className="nexus-settings-project-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setRenaming(template)}
                  aria-label={`Rename ${template.name}`}
                >
                  Rename…
                </Button>
                <Button
                  size="sm"
                  onClick={() => void exportFile(template)}
                  aria-label={`Export ${template.name} to a file`}
                >
                  Export file…
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => void remove(template)}
                  aria-label={`Delete ${template.name}`}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {renaming && (
        <RenameTemplateDialog
          template={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => void load()}
        />
      )}
    </SettingsGroup>
  )
}

function RenameTemplateDialog({
  template,
  onClose,
  onSaved
}: {
  template: ProjectTemplateSummary
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(template.name)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const result = await window.nexusAPI.renameProjectTemplate(template.id, name)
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
      title={`Rename ${template.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Rename template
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
          label="Template name"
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
