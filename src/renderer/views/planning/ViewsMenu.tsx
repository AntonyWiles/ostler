import { useState } from 'react'
import type { TaskView } from '../../hooks/useTaskFilters'
import { Button, Dialog, InlineAlert, Menu, TextField, type MenuEntry } from '../../ui'
import { Check, Layers, Pencil, Plus, RefreshCw, Trash2 } from '../../ui/icons'
import { pinEntries, usePins } from '../../pins/PinsProvider'
import { t } from '@shared/i18n'
import { useShown } from '../../navigation/interface-level'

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
  const pins = usePins()
  // How much to show: saved views are Standard; with one saved, the menu shows at every level.
  const shown = useShown('toolbar:saved-views', view.views.length > 0 || active !== null)

  const run = async (action: () => Promise<void>) => {
    setError(null)
    try {
      await action()
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('tasks:viewsMenu.didNotWorkTry'))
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
      label: t('tasks:viewsMenu.views'),
      items: [
        {
          label: t('tasks:viewsMenu.defaultView'),
          checked: active === null,
          checkKind: 'radio' as const,
          onSelect: () => view.selectView(null)
        },
        ...view.views.map((saved) => ({
          label: saved.name,
          checked: active?.id === saved.id,
          checkKind: 'radio' as const,
          onSelect: () => view.selectView(saved.id)
        }))
      ]
    },
    { type: 'separator' },
    { label: t('tasks:viewsMenu.saveView2'), icon: Plus, onSelect: () => open('save') },
    ...(active && view.isChanged
      ? [
          {
            label: t('tasks:viewsMenu.update', { activeName: active.name }),
            icon: RefreshCw,
            onSelect: () => void run(view.updateActive)
          }
        ]
      : []),
    ...(active
      ? [
          { label: t('tasks:viewsMenu.rename'), icon: Pencil, onSelect: () => open('rename') },
          {
            label: t('tasks:viewsMenu.delete', { activeName: active.name }),
            icon: Trash2,
            tone: 'danger' as const,
            onSelect: () => void run(() => view.remove(active.id))
          }
        ]
      : []),
    {
      label: t('tasks:viewsMenu.setDefaultProject'),
      icon: Check,
      hint: t('tasks:viewsMenu.openViewWhatShowing'),
      onSelect: () => void run(view.setAsDefault)
    },
    // Pins (N5.2a): the saved view on show.
    ...(active?.projectId
      ? pinEntries(pins, {
          kind: 'saved-view',
          targetId: active.id,
          projectId: active.projectId,
          title: active.name
        })
      : [])
  ]

  if (!shown) return null
  const label = active ? active.name : t('tasks:viewsMenu.defaultView')
  return (
    <>
      <Menu
        label={t('tasks:viewsMenu.views')}
        items={items}
        renderTrigger={(trigger) => (
          <Button
            {...trigger}
            size="sm"
            variant="ghost"
            icon={Layers}
            aria-label={
              view.isChanged
                ? t('tasks:viewsMenu.ariaChanged', { label })
                : t('tasks:viewsMenu.aria', { label })
            }
            className="task-toolbar__views"
          >
            {view.isChanged ? t('tasks:viewsMenu.labelChanged', { label }) : label}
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
        title={
          naming === 'rename' ? t('tasks:viewsMenu.renameView') : t('tasks:viewsMenu.saveView')
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setNaming(null)}>
              {t('tasks:viewsMenu.cancel')}
            </Button>
            <Button variant="primary" disabled={!name.trim()} onClick={() => void submit()}>
              {naming === 'rename' ? t('tasks:viewsMenu.rename2') : t('tasks:viewsMenu.save')}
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
            label={t('tasks:viewsMenu.name')}
            data-autofocus
            maxLength={80}
            value={name}
            error={error ?? undefined}
            hint={naming === 'save' ? t('tasks:viewsMenu.savesFilterSearchView') : undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </form>
      </Dialog>
    </>
  )
}
