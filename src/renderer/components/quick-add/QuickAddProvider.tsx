import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { Dialog } from '../../ui'
import { shortcut } from '../../navigation/shortcuts'
import { QuickAddForm } from './QuickAddForm'
import { t } from '@shared/i18n'

interface QuickAddApi {
  /** Opens quick add, with this project chosen when given. */
  open: (options?: { projectId?: string | null }) => void
}

const QuickAddContext = createContext<QuickAddApi>({ open: () => {} })

export function useQuickAdd(): QuickAddApi {
  return useContext(QuickAddContext)
}

/**
 * Quick add from anywhere (P5.6): Ctrl+Shift+N, or Ctrl+N in a project with
 * that project chosen. Inside the app only; a system-wide hotkey is P8.2.
 */
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ projectId: string | null } | null>(null)
  const open = useCallback(
    (options?: { projectId?: string | null }) =>
      setState({ projectId: options?.projectId ?? null }),
    []
  )
  const api = useMemo(() => ({ open }), [open])
  return (
    <QuickAddContext.Provider value={api}>
      {children}
      <Dialog
        open={state !== null}
        onClose={() => setState(null)}
        title={t('tasks:quickAddProvider.quickAdd')}
        description={t('tasks:quickAddProvider.typeTaskLabelPerson', {
          keys: shortcut('quick-add').keys
        })}
        size="lg"
      >
        {state && (
          <QuickAddForm
            variant="dialog"
            autoFocus
            defaultProjectId={state.projectId}
            onCreated={() => setState(null)}
          />
        )}
      </Dialog>
    </QuickAddContext.Provider>
  )
}
