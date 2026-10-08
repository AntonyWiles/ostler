import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { LibraryItem, PlanningWorkItem } from '@shared/nexus-api'
import { taskStatusLabel } from '@shared/task-labels'
import { useNexus } from '../context/NexusContext'
import { useDismissable } from '../hooks/useDismissable'
import { projectFolder } from '@shared/project-folder'
import { useFeatures, viewContext } from '../navigation/features'
import { allProjectViews, globalViews, settingsSections } from '../navigation/registry'
import { homePath, parseAppPath, projectPath, settingsPath, taskPath } from '../navigation/paths'
import { agentsDestination } from './Sidebar'
import { useAgentActivity } from '../shell/AgentActivity'
import { Portal } from '../ui'
import './CommandPalette.css'

interface Command {
  id: string
  /** Grouping label shown once above its run of results. */
  group: string
  label: string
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

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const close = () => setOpen(false)
  const backdropProps = useDismissable(close, { enabled: open })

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
      for (const view of allProjectViews(viewContext(features, currentProject))) {
        list.push({
          id: `current:${view.id}`,
          group: currentProject.name,
          label: view.label,
          keywords: view.keywords,
          run: go(projectPath(currentProject.id, view.id))
        })
      }
      list.push({
        id: 'current:new-task',
        group: currentProject.name,
        label: 'New task',
        keywords: ['add', 'create'],
        run: go(projectPath(currentProject.id, undefined, { newTask: '1' }))
      })
    }

    list.push({
      id: 'new-project',
      group: 'Create',
      label: 'New project',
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
          : view.id === 'settings'
            ? settingsPath()
            : agentsDestination(projects, currentProject?.id ?? null, activity.byProject)
      list.push({
        id: `global:${view.id}`,
        group: 'Go to',
        label: view.label,
        keywords: view.keywords,
        run: go(to)
      })
    }

    for (const project of projects) {
      list.push({
        id: `project:${project.id}`,
        group: 'Projects',
        label: project.name,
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
          searchOnly: true,
          run: go(projectPath(project.id, undefined, { newTask: '1' }))
        },
        {
          id: `note:${project.id}`,
          group: 'Create',
          label: `New note in ${project.name}`,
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
        run: go('/dev/ui')
      })
    }

    for (const { item, project } of workItems) {
      list.push({
        id: `item:${item.id}`,
        group: 'Tasks',
        label: item.title,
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

  if (!open) return null

  const onInputKeyDown = (event: React.KeyboardEvent) => {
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

  let lastGroup = ''
  return (
    <Portal>
      <div className="nexus-palette-backdrop" role="presentation" {...backdropProps}>
        <div className="nexus-palette" role="dialog" aria-modal="true" aria-label="Command palette">
          <input
            ref={inputRef}
            className="nexus-palette-input"
            placeholder="Go to a project, view, setting, task or Library item…"
            aria-label="Command palette search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={onInputKeyDown}
          />
          <ul className="nexus-palette-results" role="listbox" aria-label="Results">
            {results.length === 0 && <li className="nexus-palette-empty">No matches</li>}
            {results.map((command, index) => {
              const heading = command.group === lastGroup ? null : command.group
              lastGroup = command.group
              return (
                <React.Fragment key={command.id}>
                  {heading && <li className="nexus-palette-group">{heading}</li>}
                  <li
                    ref={index === activeIndex ? activeRef : undefined}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`nexus-palette-item${index === activeIndex ? ' is-active' : ''}`}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={command.run}
                  >
                    <span className="nexus-palette-label">{command.label}</span>
                    {command.hint && <span className="nexus-palette-hint">{command.hint}</span>}
                  </li>
                </React.Fragment>
              )
            })}
          </ul>
          <footer className="nexus-palette-footer">
            <span>↑↓ move</span>
            <span>↵ open</span>
            <span>esc close</span>
          </footer>
        </div>
      </div>
    </Portal>
  )
}
