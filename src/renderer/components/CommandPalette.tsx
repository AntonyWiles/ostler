import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { LibraryItem, PlanningWorkItem } from '@shared/nexus-api'
import { taskStatusLabel } from '@shared/task-labels'
import { useNexus } from '../context/NexusContext'
import { projectFolder } from '@shared/project-folder'
import { useFeatures, viewContext } from '../navigation/features'
import {
  allProjectViews,
  globalViews,
  projectViews,
  settingsSections
} from '../navigation/registry'
import { projectViewKeys, shortcut } from '../navigation/shortcuts'
import {
  homePath,
  inboxPath,
  parseAppPath,
  projectPath,
  settingsPath,
  taskPath
} from '../navigation/paths'
import { useQuickAdd } from './quick-add/QuickAddProvider'
import { agentsDestination } from './Sidebar'
import { useAgentActivity } from '../shell/AgentActivity'
import { Dialog, Kbd, SearchField } from '../ui'
import {
  FileText,
  FolderKanban,
  Icon,
  ListChecks,
  Plus,
  Settings,
  type LucideIcon
} from '../ui/icons'
import './CommandPalette.css'

interface Command {
  id: string
  /** Grouping label shown once above its run of results. */
  group: string
  label: string
  icon: LucideIcon
  /** A keyboard shortcut that does the same, as Kbd shows it. */
  keys?: string
  /** Right-aligned context: a project name, a status, a path. */
  hint?: string
  /** Extra words the search matches. */
  keywords?: readonly string[]
  /** Shown only when the search has text (records, and every project's views). */
  searchOnly?: boolean
  run: () => void
}

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opens the new-project wizard. */
  onNewProject: () => void
}

/**
 * Ctrl+K: jump to any view, project, setting, task or Library item, or start
 * a new task or project. Its entries come from the navigation registry; the
 * only lists it holds are the records it searches.
 *
 * Tasks are the reason this exists: reaching one used to mean picking its
 * project, picking a view, then finding it in a column.
 */
export function CommandPalette({ open, onOpenChange, onNewProject }: CommandPaletteProps) {
  const { projects } = useNexus()
  const features = useFeatures()
  const activity = useAgentActivity()
  const quickAdd = useQuickAdd()
  const navigate = useNavigate()
  const location = useLocation()
  const setOpen = onOpenChange
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [workItems, setWorkItems] = useState<Array<{ item: PlanningWorkItem; project: string }>>([])
  const [libraryItems, setLibraryItems] = useState<Array<{ item: LibraryItem; project: string }>>(
    []
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef<HTMLLIElement>(null)
  const listId = useId()

  // Records are fetched when the palette opens rather than kept in sync: the
  // palette is short-lived, and a stale list is worse than a 20ms query.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    let cancelled = false
    void Promise.all(
      projects.map(async (project) => {
        const result = await window.nexusAPI.getPlanningWorkItems(project.id)
        return result.ok ? result.value.map((item) => ({ item, project: project.name })) : []
      })
    ).then((batches) => {
      if (!cancelled) setWorkItems(batches.flat())
    })
    void Promise.all(
      projects.map(async (project) => {
        const result = await window.nexusAPI.listLibraryItems(project.id, {})
        return result.ok ? result.value.map((item) => ({ item, project: project.name })) : []
      })
    ).then((batches) => {
      if (!cancelled) setLibraryItems(batches.flat())
    })
    return () => {
      cancelled = true
    }
  }, [open, projects])

  const close = () => setOpen(false)

  const here = parseAppPath(location.pathname)
  const currentProjectId = here && 'projectId' in here ? here.projectId : null
  const currentProject = projects.find((project) => project.id === currentProjectId) ?? null

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => {
      navigate(to)
      setOpen(false)
    }
    const list: Command[] = []

    if (currentProject) {
      const ctx = viewContext(features, currentProject)
      const tabs = projectViews(ctx)
      for (const view of allProjectViews(ctx)) {
        list.push({
          id: `current:${view.id}`,
          group: currentProject.name,
          label: view.label,
          icon: view.icon,
          keys: projectViewKeys(tabs.findIndex((tab) => tab.id === view.id)),
          keywords: view.keywords,
          run: go(projectPath(currentProject.id, view.id))
        })
      }
      list.push({
        id: 'current:new-task',
        group: currentProject.name,
        label: 'New task',
        icon: Plus,
        keywords: ['add', 'create'],
        run: go(projectPath(currentProject.id, undefined, { newTask: '1' }))
      })
    }

    list.push({
      id: 'quick-add',
      group: 'Create',
      label: 'Quick add task',
      icon: Plus,
      keys: shortcut('quick-add').keys,
      keywords: ['add', 'create', 'task', 'capture'],
      run: () => {
        setOpen(false)
        quickAdd.open({ projectId: currentProject?.id ?? null })
      }
    })
    list.push({
      id: 'new-project',
      group: 'Create',
      label: 'New project',
      icon: Plus,
      keywords: ['add', 'create'],
      run: () => {
        setOpen(false)
        onNewProject()
      }
    })

    for (const view of globalViews(viewContext(features))) {
      const to =
        view.id === 'home'
          ? homePath()
          : view.id === 'inbox'
            ? inboxPath()
            : view.id === 'settings'
              ? settingsPath()
              : agentsDestination(projects, currentProject?.id ?? null, activity.byProject)
      const keys = 'shortcut' in view && view.shortcut ? shortcut(view.shortcut) : undefined
      list.push({
        id: `global:${view.id}`,
        group: 'Go to',
        label: view.label,
        icon: view.icon,
        // A shortcut a later package builds is not offered yet.
        keys: keys && !keys.since ? keys.keys : undefined,
        keywords: view.keywords,
        run: go(to)
      })
    }

    for (const project of projects) {
      list.push({
        id: `project:${project.id}`,
        group: 'Projects',
        label: project.name,
        icon: FolderKanban,
        hint: projectFolder(project) ?? 'No folder',
        run: go(projectPath(project.id))
      })
    }

    for (const project of projects) {
      if (project.id === currentProject?.id) continue
      for (const view of allProjectViews(viewContext(features, project))) {
        list.push({
          id: `view:${project.id}:${view.id}`,
          group: 'Project views',
          label: `${project.name}: ${view.label}`,
          icon: view.icon,
          keywords: view.keywords,
          searchOnly: true,
          run: go(projectPath(project.id, view.id))
        })
      }
      list.push(
        {
          id: `new-task:${project.id}`,
          group: 'Create',
          label: `New task in ${project.name}`,
          icon: Plus,
          searchOnly: true,
          run: go(projectPath(project.id, undefined, { newTask: '1' }))
        },
        {
          id: `note:${project.id}`,
          group: 'Create',
          label: `New note in ${project.name}`,
          icon: Plus,
          searchOnly: true,
          run: go(projectPath(project.id, 'library', { new: 'note' }))
        }
      )
    }

    for (const section of settingsSections(viewContext(features))) {
      list.push({
        id: `settings:${section.id}`,
        group: 'Settings',
        label: `Settings: ${section.label}`,
        icon: Settings,
        keywords: section.keywords,
        run: go(settingsPath(section.id))
      })
    }

    // Development builds only: the route does not exist in production.
    if (import.meta.env.DEV) {
      list.push({
        id: 'dev:ui',
        group: 'Developer',
        label: 'Developer: UI gallery',
        icon: Settings,
        run: go('/dev/ui')
      })
    }

    for (const { item, project } of workItems) {
      list.push({
        id: `item:${item.id}`,
        group: 'Tasks',
        label: item.title,
        icon: ListChecks,
        hint: `${project} · ${taskStatusLabel(item.status)}`,
        searchOnly: true,
        run: go(taskPath(item.projectId, item.id))
      })
    }
    for (const { item, project } of libraryItems) {
      list.push({
        id: `library-item:${item.id}`,
        group: 'Library items',
        label: item.title,
        icon: FileText,
        hint: `${project} · ${item.kind}${item.summary ? ` · ${item.summary}` : ''}`,
        searchOnly: true,
        run: go(projectPath(item.projectId, 'library', { item: item.id }))
      })
    }
    return list
  }, [projects, workItems, libraryItems, navigate, features, currentProject, activity.byProject])

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    // No query: navigation only; records and every project's views would
    // otherwise bury it.
    if (!needle) return commands.filter((command) => !command.searchOnly).slice(0, 40)
    return commands
      .filter((command) =>
        [command.label, command.hint ?? '', ...(command.keywords ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      )
      .slice(0, 40)
  }, [commands, query])

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, results])

  const onInputKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) =>
        results.length ? (index - 1 + results.length) % results.length : 0
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      results[activeIndex]?.run()
    }
  }

  const optionId = (index: number) => `${listId}-option-${index}`
  const needle = query.trim()

  let lastGroup = ''
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Command palette"
      className="palette"
      initialFocusRef={inputRef}
      footer={
        <div className="palette__keys" aria-hidden="true">
          <span>
            <Kbd shortcut="↑" /> <Kbd shortcut="↓" /> move
          </span>
          <span>
            <Kbd shortcut="Enter" /> open
          </span>
          <span>
            <Kbd shortcut="Esc" /> close
          </span>
        </div>
      }
    >
      <SearchField
        ref={inputRef}
        label="Command palette search"
        placeholder="Go to a project, view, setting, task or Library item…"
        value={query}
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={results[activeIndex] ? optionId(activeIndex) : undefined}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={onInputKeyDown}
      />
      <ul id={listId} className="palette__results" role="listbox" aria-label="Results">
        {results.length === 0 && (
          <li className="palette__empty" role="presentation">
            No matches
          </li>
        )}
        {results.map((command, index) => {
          const heading = command.group === lastGroup ? null : command.group
          lastGroup = command.group
          return (
            <Fragment key={command.id}>
              {heading && (
                <li className="palette__group" role="presentation">
                  {heading}
                </li>
              )}
              <li
                id={optionId(index)}
                ref={index === activeIndex ? activeRef : undefined}
                role="option"
                aria-selected={index === activeIndex}
                className="palette__item"
                onMouseMove={() => setActiveIndex(index)}
                onClick={command.run}
              >
                <Icon icon={command.icon} className="palette__icon" />
                <span className="palette__label">
                  <Highlight text={command.label} needle={needle} />
                </span>
                {command.hint && <span className="palette__hint">{command.hint}</span>}
                {command.keys && <Kbd shortcut={command.keys} className="palette__kbd" />}
              </li>
            </Fragment>
          )
        })}
      </ul>
    </Dialog>
  )
}

/** The text with each case-insensitive match of the search marked. */
export function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>
  const lower = text.toLowerCase()
  const target = needle.toLowerCase()
  const parts: Array<{ text: string; match: boolean }> = []
  let from = 0
  for (let at = lower.indexOf(target); at !== -1; at = lower.indexOf(target, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false })
    parts.push({ text: text.slice(at, at + target.length), match: true })
    from = at + target.length
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false })
  return (
    <>
      {parts.map((part, index) =>
        part.match ? (
          <mark key={index}>{part.text}</mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        )
      )}
    </>
  )
}
