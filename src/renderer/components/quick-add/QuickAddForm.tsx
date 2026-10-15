import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { todayIsoDate } from '@shared/dates'
import { parseQuickAdd, type QuickAddToken } from '@shared/quick-add'
import { useNexus } from '../../context/NexusContext'
import { usePeople } from '../../context/PeopleContext'
import { useFeatures } from '../../navigation/features'
import { TasksFromTextButton } from '../tasks-from-text/TasksFromTextDialog'
import { taskPath } from '../../navigation/paths'
import { Button, Chip, Select, TextField, useToast } from '../../ui'
import { Plus } from '../../ui/icons'
import './QuickAdd.css'
import { t } from '@shared/i18n'

const TOKEN_WORDS: Record<QuickAddToken['kind'], string> = {
  get date() {
    return t('tasks:quickAddForm.token.date')
  },
  get label() {
    return t('tasks:quickAddForm.token.label')
  },
  get person() {
    return t('tasks:quickAddForm.token.person')
  },
  get priority() {
    return t('tasks:quickAddForm.token.priority')
  },
  get project() {
    return t('tasks:quickAddForm.token.project')
  }
}

/** A removed chip: its text stays in the title. Kept while the same text is still there. */
interface Ignored {
  start: number
  text: string
}

export interface QuickAddFormProps {
  /** The project chosen to start with: the current one, or the last used. */
  defaultProjectId?: string | null
  /** After a task is created. */
  onCreated?: () => void
  autoFocus?: boolean
  /** The Home field sits inline; the dialog puts it in a dialog. */
  variant?: 'inline' | 'dialog'
}

const LAST_PROJECT_KEY = 'nexus.quickAdd.project'

function readLastProject(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY)
  } catch {
    return null // a convenience only
  }
}

function writeLastProject(projectId: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, projectId)
  } catch {
    // ignore -- see readLastProject
  }
}

/**
 * Quick add (P5.6): one line becomes a task. What `parseQuickAdd` finds is
 * shown as chips before Enter creates the task; removing a chip keeps its
 * words in the title instead.
 */
export function QuickAddForm({
  defaultProjectId,
  onCreated,
  autoFocus,
  variant = 'inline'
}: QuickAddFormProps) {
  const { projects } = useNexus()
  const people = usePeople()
  const features = useFeatures()
  const navigate = useNavigate()
  const { toast } = useToast()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const open = projects.filter((project) => project.enabled)
  const [text, setText] = useState('')
  const [ignored, setIgnored] = useState<Ignored[]>([])
  const [chosenProjectId, setChosenProjectId] = useState<string>(() => {
    const wanted = defaultProjectId ?? readLastProject()
    return open.find((project) => project.id === wanted)?.id ?? open[0]?.id ?? ''
  })
  const [labels, setLabels] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A project chosen before the list had loaded, or one that went away.
  useEffect(() => {
    if (!open.some((project) => project.id === chosenProjectId) && open[0])
      setChosenProjectId(open[0].id)
  }, [open.map((project) => project.id).join(',')])

  const liveIgnored = ignored.filter(
    (entry) => text.slice(entry.start, entry.start + entry.text.length) === entry.text
  )
  const parsed = useMemo(
    () =>
      parseQuickAdd(text, {
        today: todayIsoDate(),
        locale: navigator.language,
        people: people.active.map((person) => ({
          id: person.id,
          name: person.name,
          isMe: person.isMe
        })),
        labels,
        projects: open.map((project) => ({ id: project.id, name: project.name })),
        ignore: liveIgnored.map((entry) => entry.start)
      }),
    [text, people.active, labels, open.length, liveIgnored.map((entry) => entry.start).join(',')]
  )
  const projectId = parsed.projectId ?? chosenProjectId

  // The chosen project's labels, so #Admin reuses "admin" as it is spelled.
  useEffect(() => {
    if (!projectId) return
    let cancelled = false
    void window.nexusAPI.getPlanningLabels(projectId).then((result) => {
      if (!cancelled && result.ok) setLabels(result.value.map((label) => label.name))
    })
    return () => {
      cancelled = true
    }
  }, [projectId])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!parsed.title) {
      setError(t('tasks:quickAddForm.typeWhatTask'))
      return
    }
    if (!projectId) {
      setError(t('tasks:quickAddForm.addProjectFirstTasks'))
      return
    }
    setBusy(true)
    setError(null)
    const result = await window.nexusAPI.createPlanningWorkItem(projectId, {
      title: parsed.title,
      labels: parsed.labels,
      ...(parsed.priority ? { priority: parsed.priority } : {}),
      // What you capture is yours unless you name someone: so it shows in
      // your Upcoming on Home, which lists only tasks assigned to you.
      ...((parsed.assigneeId ?? people.me?.id)
        ? { assigneeId: parsed.assigneeId ?? people.me?.id }
        : {}),
      ...(parsed.dueDate ? { targetDate: parsed.dueDate } : {})
    })
    setBusy(false)
    if (!result.ok) {
      setError(t('tasks:quickAddForm.couldntAddTask', { error: result.error }))
      return
    }
    writeLastProject(projectId)
    const project = open.find((entry) => entry.id === projectId)
    const task = result.value
    toast({
      title: project
        ? t('tasks:quickAddForm.taskAddedTo', { project: project.name })
        : t('tasks:quickAddForm.taskAddedToProject'),
      body: task.title,
      tone: 'success',
      action: {
        label: t('tasks:quickAddForm.open'),
        onClick: () => navigate(taskPath(task.projectId, task.id))
      }
    })
    setText('')
    setIgnored([])
    onCreated?.()
    inputRef.current?.focus()
  }

  const unknown = parsed.unknown.map((entry) =>
    entry.kind === 'person'
      ? t('tasks:quickAddForm.noOneCalled', { entryText: entry.text })
      : t('tasks:quickAddForm.noProjectCalled', { entryText: entry.text })
  )

  return (
    <form className={`quick-add quick-add--${variant}`} onSubmit={(event) => void submit(event)}>
      <div className="quick-add__row">
        <TextField
          ref={inputRef}
          label={t('tasks:quickAddForm.quickAddTask')}
          hideLabel
          className="quick-add__input"
          autoFocus={autoFocus}
          placeholder={t('tasks:quickAddForm.addTaskLikePay')}
          value={text}
          error={error ?? undefined}
          onChange={(event) => {
            setText(event.target.value)
            setError(null)
          }}
        />
        <Select
          label={t('tasks:quickAddForm.project')}
          hideLabel
          className="quick-add__project"
          value={projectId}
          disabled={parsed.projectId !== null || open.length === 0}
          title={parsed.projectId ? t('tasks:quickAddForm.chosenProjectText') : undefined}
          onChange={(event) => setChosenProjectId(event.target.value)}
          options={
            open.length === 0
              ? [{ value: '', label: t('tasks:quickAddForm.noProjects') }]
              : open.map((project) => ({ value: project.id, label: project.name }))
          }
        />
        <Button type="submit" variant="primary" icon={Plus} loading={busy} disabled={busy}>
          {t('tasks:quickAddForm.addTask')}
        </Button>
        <TasksFromTextButton projectId={projectId} visible={features.ai} onAdded={onCreated} />
      </div>
      {(parsed.tokens.length > 0 || unknown.length > 0) && (
        <div className="quick-add__preview" aria-live="polite">
          {parsed.tokens.length > 0 && (
            <ul className="quick-add__chips" aria-label={t('tasks:quickAddForm.whatQuickAddFound')}>
              {parsed.tokens.map((token) => (
                <li key={`${token.start}-${token.kind}`}>
                  <Chip
                    onRemove={() =>
                      setIgnored((current) => [
                        ...current,
                        { start: token.start, text: token.text }
                      ])
                    }
                    removeText={t(`tasks:quickAddForm.removeToken.${token.kind}`, {
                      value: token.display,
                      text: token.text
                    })}
                  >
                    <span className="quick-add__chip-kind">{TOKEN_WORDS[token.kind]}</span>{' '}
                    {token.isNew
                      ? t('tasks:quickAddForm.newValue', { value: token.display })
                      : token.display}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
          {unknown.map((line) => (
            <p key={line} className="quick-add__unknown">
              {t('tasks:quickAddForm.staysTitle', { line })}
            </p>
          ))}
        </div>
      )}
    </form>
  )
}
