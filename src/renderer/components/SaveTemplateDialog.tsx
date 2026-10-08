import { useState } from 'react'
import type { ProjectPackageInclude, RendererProject } from '@shared/nexus-api'
import { Button, Checkbox, Dialog, InlineAlert, TextArea, TextField, useToast } from '../ui'
import './SaveTemplateDialog.css'

const INCLUDE_CHOICES: { key: keyof ProjectPackageInclude; label: string; hint?: string }[] = [
  { key: 'tasks', label: 'Tasks', hint: 'With subtasks, checklists, dependencies and repeats.' },
  { key: 'milestones', label: 'Goals and milestones' },
  { key: 'labels', label: 'Labels and their colours' },
  { key: 'people', label: 'Who tasks are assigned to', hint: 'Matched by name when it is used.' },
  { key: 'decisions', label: 'Decisions' },
  { key: 'library', label: 'Library briefs, guides, notes and links', hint: 'Never files.' }
]

/**
 * "Save as template…" (P5.8): what to include and whether dates become
 * relative. Comments, activity, agent links and completed state never travel;
 * the template is saved in the data folder's `templates` folder.
 */
export function SaveTemplateDialog({
  project,
  onClose
}: {
  project: RendererProject
  onClose: () => void
}) {
  const { toast } = useToast()
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState('')
  const [include, setInclude] = useState<Required<Omit<ProjectPackageInclude, 'comments'>>>({
    tasks: true,
    milestones: true,
    labels: true,
    people: false,
    decisions: true,
    library: true
  })
  const [relativeDates, setRelativeDates] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (!name.trim()) {
      setError('Enter a name.')
      return
    }
    setBusy(true)
    const result = await window.nexusAPI.saveProjectAsTemplate(project.id, {
      name,
      description,
      include,
      relativeDates
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    toast({
      title: `Saved the template ${result.value.name}`,
      body: 'Start a new project from it in New project › From a template.',
      tone: 'success'
    })
    onClose()
  }

  return (
    <Dialog
      open
      title={`Save ${project.name} as a template`}
      description="Comments, activity, agent links and finished work are left out: done tasks go back to the backlog."
      onClose={onClose}
      canDismiss={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            Save template
          </Button>
        </>
      }
    >
      <form
        className="nexus-save-template"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <TextField
          label="Template name"
          value={name}
          maxLength={80}
          onChange={(event) => {
            setName(event.target.value)
            setError(null)
          }}
          data-autofocus
        />
        <TextArea
          label="Description"
          hint="Optional. One line shown in the template picker."
          value={description}
          maxLength={200}
          rows={2}
          onChange={(event) => setDescription(event.target.value)}
        />
        <fieldset className="ui-radio-group ui-radio-group--vertical">
          <legend className="ui-radio-group__legend">Include</legend>
          {INCLUDE_CHOICES.map((choice) => (
            <Checkbox
              key={choice.key}
              label={choice.label}
              hint={choice.hint}
              checked={include[choice.key as keyof typeof include]}
              onChange={(event) =>
                setInclude((current) => ({ ...current, [choice.key]: event.target.checked }))
              }
            />
          ))}
        </fieldset>
        <Checkbox
          label="Make dates relative"
          hint="Due dates become days from the day the template is used, so the plan starts then."
          checked={relativeDates}
          onChange={(event) => setRelativeDates(event.target.checked)}
        />
      </form>
    </Dialog>
  )
}
