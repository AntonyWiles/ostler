import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { useNavigate } from 'react-router-dom'
import type { AskSource, LibraryItem } from '@shared/nexus-api'
import { Dialog, useToast } from '../../ui'
import { projectPath } from '../../navigation/paths'
import { useFeatures } from '../../navigation/features'
import { AskNexusPanel, type AskCloseGuard } from './AskNexusPanel'
import { askSourcePath } from './ask-source-path'
import { t } from '@shared/i18n'

interface AskNexusApi {
  /** True when Ask Nexus can open: Nexus AI is set up. */
  available: boolean
  /** Opens Ask Nexus with this question typed in. */
  open: (question?: string) => void
}

const AskNexusContext = createContext<AskNexusApi>({ available: false, open: () => {} })

export function useAskNexus(): AskNexusApi {
  return useContext(AskNexusContext)
}

/**
 * Ask Nexus from anywhere (N8.3a): the command palette's "Ask Nexus…" and the
 * button beside Search's box open this panel. Hidden, and unopenable, while
 * Nexus AI is off.
 */
export function AskNexusProvider({ children }: { children: ReactNode }) {
  const features = useFeatures()
  const navigate = useNavigate()
  const [state, setState] = useState<{ question: string; key: number } | null>(null)
  const available = features.ai
  const open = useCallback(
    (question?: string) => {
      if (!available) return
      setState((previous) => ({ question: question ?? '', key: (previous?.key ?? 0) + 1 }))
    },
    [available]
  )
  const api = useMemo(() => ({ available, open }), [available, open])
  const { toastUndo } = useToast()
  // The panel's guard: closing a conversation of more than one question asks first.
  const closeGuard = useRef<AskCloseGuard | null>(null)
  const close = (then?: () => void) => {
    const proceed = () => {
      setState(null)
      then?.()
    }
    if (closeGuard.current) closeGuard.current(proceed)
    else proceed()
  }
  const openSource = (source: AskSource) => close(() => navigate(askSourcePath(source)))
  // Saved as a note (N8.3b): the note opens in its Library, with undo.
  const saved = (item: LibraryItem) => {
    setState(null)
    navigate(projectPath(item.projectId, 'library', { item: item.id }))
    toastUndo(t('ai:askNexus.savedNote', { title: item.title }), () =>
      window.nexusAPI.deleteLibraryItem(item.projectId, item.id)
    )
  }
  return (
    <AskNexusContext.Provider value={api}>
      {children}
      <Dialog
        open={available && state !== null}
        onClose={() => close()}
        title={t('ai:askNexus.title')}
        description={t('ai:askNexus.description')}
        size="lg"
        closeOnBackdrop={false}
      >
        {state && (
          <AskNexusPanel
            key={state.key}
            initialQuestion={state.question}
            onOpenSource={openSource}
            onSaved={saved}
            closeGuard={closeGuard}
          />
        )}
      </Dialog>
    </AskNexusContext.Provider>
  )
}
