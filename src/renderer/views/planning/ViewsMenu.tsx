import { useState } from 'react'
import type { TaskView } from '../../hooks/useTaskFilters'
import { Button, Dialog, InlineAlert, Menu, TextField, type MenuEntry } from '../../ui'
import { Check, Layers, Pencil, Plus, RefreshCw, Trash2 } from '../../ui/icons'

/**
 * The Views menu every task view's toolbar starts with (P5.7): the default
 * view, the saved views, "Save view…", "Update '<name>'" while the showing
 * view has changed, Rename, Delete (with undo) and "Set as default for this
 * project". Names are asked for in a small dialog (Electron has no prompt()).
 */
export function ViewsMenu({ view }: { view: TaskView<object> }) {
  const [naming, setNaming] = useState<null | 'save' | 'rename'>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const active = view.activeView

  const run = async (action: () => Promise<void>) => {
    setError(null)
    try {
      await action()
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not work. Try again.')
      return false
    }
  }

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) return
    const ok = await run(() =>
      naming === 'rename' && active ? view.rename(active.id, trimmed) : view.saveAs(trimmed)
    )
    if (ok) setNaming(null)
  }

  const open = (mode: 'save' | 'rename') => {
    setError(null)
    setName(mode === 'rename' ? (active?.name ?? '') : '')
    setNaming(mode)
  }

  const items: MenuEntry[] = [
    {
      type: 'group',
      label: 'Views',
      items: [
        {
          label: 'Default view',
          icon: active === null ? Check : undefined,
          onSelect: () => view.selectView(null)
        },
        ...view.views.map((saved) => ({
          label: saved.name,
          icon: active?.id === saved.id ? Check : undefined,
          onSelect: () => view.selectView(saved.id)
        }))
      ]
    },
    { type: 'separator' },
    { label: 'Save view…', icon: Plus, onSelect: () => open('save') },
    ...(active && view.isChanged
      ? [
          {
            label: `Update "${active.name}"`,
            icon: RefreshCw,
            onSelect: () => void run(view.updateActive)
          }
        ]
      : []),
    ...(active
      ? [
          { label: 'Rename…', icon: Pencil, onSelect: () => open('rename') },
          {
            label: `Delete "${active.name}"`,
            icon: Trash2,
            tone: 'danger' as const,
            onSelect: () => void run(() => view.remove(active.id))
          }
        ]
      : []),
    {
      label: 'Set as default for this project',
      icon: Check,
      hint: 'Open this view with what is showing now',
      onSelect: () => void run(view.setAsDefault)
    }
  ]

  const label = active ? active.name : 'Default view'
  return (
    <>
      <Menu
        label="Views"
        items={items}
        renderTrigger={(trigger) => (
          <Button
            {...trigger}
            size="sm"
            variant="ghost"
            icon={Layers}
            aria-label={`Views: ${label}${view.isChanged ? ', changed' : ''}`}
            className="task-toolbar__views"
          >
            {label}
            {view.isChanged ? ' (changed)' : ''}
          </Button>
        )}
      />
      {error && naming === null && (
        <InlineAlert tone="danger" className="task-toolbar__views-error">
          {error}
        </InlineAlert>
      )}
      <Dialog
        open={naming !== null}
        onClose={() => setNaming(null)}
        size="sm"
        title={naming === 'rename' ? 'Rename view' : 'Save view'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNaming(null)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!name.trim()} onClick={() => void submit()}>
              {naming === 'rename' ? 'Rename' : 'Save'}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <TextField
            label="Name"
            data-autofocus
            maxLength={80}
            value={name}
            error={error ?? undefined}
            hint={
              naming === 'save'
                ? 'Saves the filter, search and view options showing now.'
                : undefined
            }
            onChange={(event) => setName(event.target.value)}
          />
        </form>
      </Dialog>
    </>
  )
}
