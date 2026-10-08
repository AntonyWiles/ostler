import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { LibraryItem, PlanningWorkItem } from '@shared/nexus-api'
import { taskStatusLabel } from '@shared/task-labels'
import { useNexus } from '../context/NexusContext'
import { useDismissable } from '../hooks/useDismissable'
import { projectFolder } from '@shared/project-folder'
import './CommandPalette.css'

interface Command {
  id: string
  /** Grouping label shown once above its run of results. */
  group: string
  label: string
  /** Right-aligned context: a project name, a status, a path. */
  hint?: string
  run: () => void
}

const PLANNING_VIEWS = [
  'today',
  'board',
  'milestones',
  'decisions',
  'portfolio',
  'archive',
  'bin'
] as const
const SETTINGS_TABS = [
  'projects',
  'appearance',
  'ai',
  'watcher',
  'harness',
  'notifications',
  'git',
  'database',
  'about'
] as const

/**
 * Ctrl+K: jump to any project, planning view, settings tab or work item without
 * navigating there by hand.
 *
 * Work items are the reason this exists. Reaching one previously meant picking
 * its project, picking a view, then finding it in a column -- and there was no
 * way at all to reach an item in a project you were not already looking at.
 */
export function CommandPalette() {
  const { projects } = useNexus()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [workItems, setWorkItems] = useState<Array<{ item: PlanningWorkItem; project: string }>>([])
  const [libraryItems, setLibraryItems] = useState<Array<{ item: LibraryItem; project: string }>>(
    []
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.key === 'k' || event.key === 'K') || !(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      setOpen((wasOpen) => !wasOpen)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Work items are fetched when the palette opens rather than kept in sync:
  // the palette is short-lived, and a stale list is worse than a 20ms query.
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

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => {
      navigate(to)
      setOpen(false)
    }
    const firstProjectId = projects[0]?.id ?? ''
    // Development builds only: the route does not exist in production.
    const developer: Command[] = import.meta.env.DEV
      ? [{ id: 'dev:ui', group: 'Developer', label: 'Developer: UI gallery', run: go('/dev/ui') }]
      : []
    return [
      ...projects.map((project) => ({
        id: `project:${project.id}`,
        group: 'Projects',
        label: project.name,
        hint: projectFolder(project) ?? 'No folder',
        run: go(`/project/${project.id}`)
      })),
      ...projects.map((project) => ({
        id: `library:${project.id}`,
        group: 'Library',
        label: `Library: ${project.name}`,
        run: go(`/project/${project.id}?tab=library`)
      })),
      ...projects.map((project) => ({
        id: `note:${project.id}`,
        group: 'Library',
        label: `New note in ${project.name}`,
        run: go(`/project/${project.id}?tab=library&new=note`)
      })),
      ...projects.map((project) => ({
        id: `plan:${project.id}`,
        group: 'Plan',
        label: `Plan ${project.name}`,
        run: go(`/?project=${project.id}`)
      })),
      ...PLANNING_VIEWS.map((view) => ({
        id: `view:${view}`,
        group: 'Planning views',
        label: view === 'bin' ? 'Recycle bin' : view.charAt(0).toUpperCase() + view.slice(1),
        run: go(`/?project=${firstProjectId}&view=${view}`)
      })),
      ...SETTINGS_TABS.map((tab) => ({
        id: `settings:${tab}`,
        group: 'Settings',
        label: `Settings: ${tab.charAt(0).toUpperCase() + tab.slice(1)}`,
        run: go(`/settings?tab=${tab}`)
      })),
      ...developer,
      ...workItems.map(({ item, project }) => ({
        id: `item:${item.id}`,
        group: 'Work items',
        label: item.title,
        hint: `${project} · ${taskStatusLabel(item.status)}`,
        run: go(`/?project=${item.projectId}&item=${item.id}`)
      })),
      ...libraryItems.map(({ item, project }) => ({
        id: `library-item:${item.id}`,
        group: 'Library items',
        label: item.title,
        hint: `${project} · ${item.kind}${item.summary ? ` · ${item.summary}` : ''}`,
        run: go(`/project/${item.projectId}?tab=library&item=${item.id}`)
      }))
    ]
  }, [projects, workItems, libraryItems, navigate])

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    // No query: skip work items and library items, which would otherwise bury
    // the navigation commands under every record in every project.
    if (!needle)
      return commands
        .filter((command) => command.group !== 'Work items' && command.group !== 'Library items')
        .slice(0, 40)
    return commands
      .filter((command) => `${command.label} ${command.hint ?? ''}`.toLowerCase().includes(needle))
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
    <div className="nexus-palette-backdrop" role="presentation" {...backdropProps}>
      <div className="nexus-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={inputRef}
          className="nexus-palette-input"
          placeholder="Go to a project, view, setting, work item or library item…"
          aria-label="Command palette search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={onInputKeyDown}
        />
        <ul className="nexus-palette-results" role="listbox">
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
  )
}
