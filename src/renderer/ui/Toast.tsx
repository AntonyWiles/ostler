import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { useAnnounce } from './Announcer'
import { Button } from './Button'
import { ErrorText } from './ErrorText'
import { IconButton } from './IconButton'
import { Portal } from './Portal'
import { CircleAlert, CircleCheck, Icon, Info, TriangleAlert, Undo2, X } from './icons'
import { cx } from './cx'
import './Toast.css'
import { t } from '@shared/i18n'

/** How long a toast stays before it goes on its own. Hover or focus pauses it. */
export const TOAST_DURATION_MS = 6000

export type ToastTone = 'info' | 'success' | 'warning' | 'danger'

export interface ToastAction {
  label: string
  onClick: () => void | Promise<unknown>
}

export interface ToastOptions {
  title: string
  body?: ReactNode
  tone?: ToastTone
  action?: ToastAction
  /** A second choice beside `action`, such as "Leave them"; it closes the toast too. */
  secondaryAction?: ToastAction
}

interface ToastEntry extends ToastOptions {
  id: number
  /** Set by toastUndo: the action Ctrl+Z runs. */
  undo?: () => void | Promise<unknown>
}

export interface ToastApi {
  /** Shows a toast; returns its id. */
  toast: (options: ToastOptions) => number
  /**
   * The standard undo pattern: the action already happened, and this offers to
   * take it back (the Undo button, or Ctrl+Z while the toast is showing).
   */
  toastUndo: (title: string, undo: () => void | Promise<unknown>, body?: ReactNode) => number
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const TONE_ICON = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert }

const NON_TEXT_INPUTS = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']

/** True when Ctrl+Z belongs to a text field's own undo rather than to a toast or a drawer. */
export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement) return !target.readOnly
  if (target instanceof HTMLInputElement) {
    return !target.readOnly && !NON_TEXT_INPUTS.includes(target.type)
  }
  return !!target.closest('[role="textbox"], .monaco-editor')
}

/**
 * Hosts the toast stack: bottom right, above the status bar. Each toast is
 * said once, through the app's live region (P9.2), and never takes focus.
 * Mounted once, in App.tsx; anything below it calls `useToast()`.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((entry) => entry.id !== id))
  }, [])

  const announce = useAnnounce()
  const show = useCallback(
    (options: Omit<ToastEntry, 'id'>) => {
      const id = nextId.current++
      setToasts((list) => [...list, { tone: 'info', ...options, id }])
      announce(toastWords(options))
      return id
    },
    [announce]
  )

  const toastUndo = useCallback(
    (title: string, undo: () => void | Promise<unknown>, body?: ReactNode) =>
      show({
        title,
        body,
        tone: 'success',
        undo,
        action: { label: t('common:toast.undo'), onClick: undo }
      }),
    [show]
  )

  const api = useMemo<ToastApi>(
    () => ({ toast: (options) => show(options), toastUndo, dismiss }),
    [show, toastUndo, dismiss]
  )

  // Ctrl+Z runs the newest visible toast's undo, unless focus is in a text
  // field, where Ctrl+Z is the field's own undo.
  const toastsRef = useRef(toasts)
  toastsRef.current = toasts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      if (event.key.toLowerCase() !== 'z' || isEditable(event.target)) return
      const newest = [...toastsRef.current].reverse().find((entry) => entry.undo)
      if (!newest?.undo) return
      event.preventDefault()
      dismiss(newest.id)
      void newest.undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Portal>
        <section className="ui-toaster" aria-label={t('common:toast.notifications')}>
          <ol className="ui-toaster__list">
            {toasts.map((entry) => (
              <ToastItem key={entry.id} entry={entry} onDismiss={() => dismiss(entry.id)} />
            ))}
          </ol>
        </section>
      </Portal>
    </ToastContext.Provider>
  )
}

/**
 * What a toast says aloud: its title, its body when that is text, and its
 * actions, both of them when it has two, in the order they show.
 */
export function toastWords(
  options: Pick<ToastOptions, 'title' | 'body' | 'action' | 'secondaryAction'>
): string {
  const body = typeof options.body === 'string' ? options.body : ''
  // The secondary action shows first, beside the main one.
  const labels = [options.secondaryAction?.label, options.action?.label].filter(
    (label): label is string => !!label?.trim()
  )
  const action =
    labels.length === 2
      ? t('common:toast.availableBoth', { firstLabel: labels[0], secondLabel: labels[1] })
      : labels.length === 1
        ? t('common:toast.available', { actionLabel: labels[0] })
        : ''
  return [options.title, body, action]
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(' ')
}

function ToastItem({ entry, onDismiss }: { entry: ToastEntry; onDismiss: () => void }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(TOAST_DURATION_MS)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  const paused = hovered || focused

  useEffect(() => {
    if (paused) return
    const startedAt = Date.now()
    const timer = setTimeout(() => dismissRef.current(), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt))
    }
  }, [paused])

  const tone = entry.tone ?? 'info'
  const action = entry.action
  return (
    <li
      className={cx('ui-toast', `ui-toast--${tone}`)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      <span className="ui-toast__icon">
        <Icon icon={entry.undo ? Undo2 : TONE_ICON[tone]} />
      </span>
      <div className="ui-toast__text">
        <p className="ui-toast__title">{entry.title}</p>
        {entry.body && (
          <div className="ui-toast__body">
            <ErrorText>{entry.body}</ErrorText>
          </div>
        )}
      </div>
      {entry.secondaryAction && (
        <Button
          size="sm"
          variant="ghost"
          className="ui-toast__action"
          onClick={() => {
            onDismiss()
            void entry.secondaryAction!.onClick()
          }}
        >
          {entry.secondaryAction.label}
        </Button>
      )}
      {action && (
        <Button
          size="sm"
          variant="ghost"
          className="ui-toast__action"
          onClick={() => {
            onDismiss()
            void action.onClick()
          }}
        >
          {action.label}
        </Button>
      )}
      <IconButton
        label={t('common:toast.dismissNotification')}
        icon={X}
        size="sm"
        onClick={onDismiss}
      />
    </li>
  )
}

/**
 * `toast(...)`, `toastUndo(title, undo)` and `dismiss(id)`. Outside a
 * ToastProvider (some component tests) they do nothing: a toast only reports
 * what already happened, so dropping one loses no work.
 */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NO_TOASTS
}

const NO_TOASTS: ToastApi = { toast: () => -1, toastUndo: () => -1, dismiss: () => {} }
