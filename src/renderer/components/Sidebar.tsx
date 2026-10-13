import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { RendererProject } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../context/NexusContext'
import { useFeatures, viewContext } from '../navigation/features'
import { globalViews, SIDEBAR_PROJECTS_ORDER, type GlobalViewId } from '../navigation/registry'
import {
  homePath,
  inboxPath,
  myWorkPath,
  parseAppPath,
  projectPath,
  helpPath,
  searchPath,
  timesheetPath,
  workloadPath,
  settingsPath
} from '../navigation/paths'
import { shortcut } from '../navigation/shortcuts'
import { useAgentActivity } from '../shell/AgentActivity'
import { useHomeFeed } from '../hooks/useHomeFeed'
import { useProjectActions } from './ProjectActions'
import { HelpMenu } from './help/HelpMenu'
import { dropProject, moveProject } from './sidebar-order'
import {
  ContextMenu,
  IconButton,
  Kbd,
  Tooltip,
  VisuallyHidden,
  useToast,
  type MenuEntry
} from '../ui'
import {
  ArrowDown,
  ArrowUp,
  Hexagon,
  Icon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  type LucideIcon
} from '../ui/icons'
import './Sidebar.css'
import { t } from '@shared/i18n'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapsed: () => void
  onOpenPalette: () => void
  onNewProject: () => void
}

/**
 * The app's sidebar: Home
 * and Inbox, the Projects list, then Agents and Settings, all from the view
 * registry. Projects reorder by dragging or Alt+↑/↓, saved as the order of
 * `config.projects`; right-click (or Shift+F10) opens their actions.
 */
export function Sidebar({
  collapsed,
  onToggleCollapsed,
  onOpenPalette,
  onNewProject
}: SidebarProps) {
  const location = useLocation()
  const { projects, refreshProjects } = useNexus()
  const features = useFeatures()
  const activity = useAgentActivity()
  const views = globalViews(viewContext(features))
  const inbox = useHomeFeed(() => window.nexusAPI.getInbox())
  const unread = inbox.value?.unreadCount ?? 0
  const here = parseAppPath(location.pathname)
  const currentProjectId = here && 'projectId' in here ? here.projectId : null

  const destination = (id: GlobalViewId): string => {
    if (id === 'home') return homePath()
    if (id === 'inbox') return inboxPath()
    if (id === 'my-work') return myWorkPath()
    if (id === 'settings') return settingsPath()
    if (id === 'search') return searchPath()
    if (id === 'timesheet') return timesheetPath()
    if (id === 'workload') return workloadPath()
    if (id === 'help') return helpPath()
    return agentsDestination(projects, currentProjectId, activity.byProject)
  }
  const isActive = (id: GlobalViewId): boolean =>
    (id === 'home' && here?.kind === 'home') ||
    (id === 'inbox' && here?.kind === 'inbox') ||
    (id === 'my-work' && here?.kind === 'my-work') ||
    (id === 'settings' && here?.kind === 'settings') ||
    (id === 'agents' && here?.kind === 'project' && here.view === 'agents')

  const renderViewLink = (view: (typeof views)[number]) => (
    <SidebarLink
      key={view.id}
      to={destination(view.id)}
      label={view.label}
      icon={view.icon}
      active={isActive(view.id)}
      collapsed={collapsed}
      count={
        view.id === 'agents' && activity.running > 0
          ? activity.running
          : view.id === 'inbox' && unread > 0
            ? unread
            : undefined
      }
      countLabel={
        view.id === 'inbox'
          ? t('navigation:sidebar.unread', { unread })
          : t('navigation:sidebar.running', { running: activity.running })
      }
    />
  )

  return (
    <aside
      className={`nexus-sidebar${collapsed ? ' collapsed' : ''}`}
      aria-label={t('navigation:sidebar.sidebar')}
    >
      <div className="nexus-sidebar-header">
        <div className="nexus-sidebar-logo">
          <Icon icon={Hexagon} size="lg" className="logo-icon" />
          {!collapsed && <span>{BRAND.name}</span>}
        </div>
        <IconButton
          label={
            collapsed
              ? t('navigation:sidebar.expandSidebar')
              : t('navigation:sidebar.collapseSidebar')
          }
          shortcut={shortcut('sidebar').keys}
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          size="sm"
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
        />
      </div>

      <div className="nexus-sidebar-search">
        <Tooltip
          content={collapsed ? t('navigation:sidebar.search') : null}
          shortcut={collapsed ? shortcut('palette').keys : undefined}
        >
          <button
            type="button"
            className="nexus-sidebar-link nexus-sidebar-search-button"
            onClick={onOpenPalette}
            aria-label={collapsed ? t('navigation:sidebar.search') : undefined}
            aria-keyshortcuts="Control+K"
          >
            <Icon icon={Search} />
            {!collapsed && (
              <>
                <span className="nexus-sidebar-label">{t('navigation:sidebar.search2')}</span>
                <Kbd shortcut={shortcut('palette').keys} />
              </>
            )}
          </button>
        </Tooltip>
      </div>

      <nav className="nexus-sidebar-nav" aria-label={t('navigation:sidebar.main')}>
        {views.filter((view) => view.order < SIDEBAR_PROJECTS_ORDER).map(renderViewLink)}
      </nav>

      <ProjectList
        projects={projects}
        collapsed={collapsed}
        currentProjectId={currentProjectId}
        onNewProject={onNewProject}
        onReordered={() => void refreshProjects()}
      />

      <nav
        className="nexus-sidebar-nav nexus-sidebar-nav--end"
        aria-label={t('navigation:sidebar.more')}
      >
        {views.filter((view) => view.order >= SIDEBAR_PROJECTS_ORDER).map(renderViewLink)}
        <HelpMenu collapsed={collapsed} />
      </nav>
    </aside>
  )
}

/**
 * Where the sidebar's Agents entry goes: the current project's Agents view,
 * else a project with agents running, else the first project with a folder.
 * Agents work in a folder, so with none linked it opens Settings › Projects.
 */
export function agentsDestination(
  projects: RendererProject[],
  currentProjectId: string | null,
  running: Record<string, number>
): string {
  const withFolder = projects.filter((project) => projectFolder(project) !== null)
  const target =
    withFolder.find((project) => project.id === currentProjectId) ??
    withFolder.find((project) => (running[project.id] ?? 0) > 0) ??
    withFolder[0]
  return target ? projectPath(target.id, 'agents') : settingsPath('projects')
}

function SidebarLink({
  to,
  label,
  icon,
  active,
  collapsed,
  count,
  countLabel
}: {
  to: string
  label: string
  icon: LucideIcon
  active: boolean
  collapsed: boolean
  count?: number
  countLabel?: string
}) {
  return (
    <Tooltip content={collapsed ? label : null} placement="right-start">
      <Link
        to={to}
        className={`nexus-sidebar-link${active ? ' active' : ''}`}
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
      >
        <Icon icon={icon} />
        {!collapsed && <span className="nexus-sidebar-label">{label}</span>}
        {count !== undefined && (
          <span className="nexus-sidebar-count" aria-label={countLabel}>
            {count}
          </span>
        )}
      </Link>
    </Tooltip>
  )
}

function ProjectList({
  projects,
  collapsed,
  currentProjectId,
  onNewProject,
  onReordered
}: {
  projects: RendererProject[]
  collapsed: boolean
  currentProjectId: string | null
  onNewProject: () => void
  onReordered: () => void
}) {
  const { toast } = useToast()
  const actions = useProjectActions()
  // Shown at once while the save is in flight; dropped when the pushed
  // project list arrives (or the save fails).
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>())

  const savedIds = projects.map((project) => project.id)
  useEffect(() => setPendingOrder(null), [savedIds.join('\n')])
  const ids = pendingOrder ?? savedIds
  const byId = new Map(projects.map((project) => [project.id, project]))
  const ordered = ids.map((id) => byId.get(id)).filter((p): p is RendererProject => Boolean(p))

  useEffect(() => {
    if (!focusId) return
    linkRefs.current.get(focusId)?.focus()
    setFocusId(null)
  }, [focusId, ids.join('\n')])

  const save = async (next: string[], keepFocusOn?: string) => {
    if (next.join('\n') === ids.join('\n')) return
    setPendingOrder(next)
    if (keepFocusOn) setFocusId(keepFocusOn)
    const result = await window.nexusAPI.reorderProjects(next)
    if (!result.ok) {
      setPendingOrder(null)
      toast({
        title: t('navigation:sidebar.couldnTSaveProject'),
        body: result.error,
        tone: 'danger'
      })
      return
    }
    onReordered()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>, id: string) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    void save(moveProject(ids, id, event.key === 'ArrowUp' ? -1 : 1), id)
  }

  // The pointer's way to reorder without dragging (P9.2, WCAG 2.5.7), as
  // Alt+Up and Alt+Down are the keyboard's.
  const orderItems = (id: string): MenuEntry[] => {
    const index = ids.indexOf(id)
    return [
      { type: 'separator' },
      {
        label: t('navigation:sidebar.moveUp'),
        icon: ArrowUp,
        disabled: index <= 0,
        onSelect: () => void save(moveProject(ids, id, -1), id)
      },
      {
        label: t('navigation:sidebar.moveDown'),
        icon: ArrowDown,
        disabled: index === -1 || index >= ids.length - 1,
        onSelect: () => void save(moveProject(ids, id, 1), id)
      }
    ]
  }

  const onDrop = (event: DragEvent, targetId: string) => {
    event.preventDefault()
    const draggedId = event.dataTransfer.getData('text/x-nexus-project') || dragging
    setDragging(null)
    if (draggedId) void save(dropProject(ids, draggedId, targetId))
  }

  return (
    <section className="nexus-sidebar-projects" aria-labelledby="nexus-sidebar-projects-title">
      <div className="nexus-sidebar-projects-header">
        {collapsed ? (
          <VisuallyHidden>
            <h2 id="nexus-sidebar-projects-title">{t('navigation:sidebar.projects')}</h2>
          </VisuallyHidden>
        ) : (
          <h2 id="nexus-sidebar-projects-title" className="projects-title">
            {t('navigation:sidebar.projects')}
          </h2>
        )}
        <IconButton
          label={t('navigation:sidebar.newProject')}
          icon={Plus}
          size="sm"
          onClick={onNewProject}
        />
      </div>
      <ul className="projects-list">
        {ordered.map((project) => {
          const active = project.id === currentProjectId
          return (
            <li
              key={project.id}
              className={dragging === project.id ? 'is-dragging' : undefined}
              onDragOver={(event) => {
                if (dragging) event.preventDefault()
              }}
              onDrop={(event) => onDrop(event, project.id)}
            >
              <ContextMenu
                label={t('navigation:sidebar.actions', { projectName: project.name })}
                items={[...actions.items(project), ...orderItems(project.id)]}
              >
                <Link
                  ref={(node) => {
                    if (node) linkRefs.current.set(project.id, node)
                    else linkRefs.current.delete(project.id)
                  }}
                  to={projectPath(project.id)}
                  className={`nexus-sidebar-link project-link${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  aria-label={collapsed ? project.name : undefined}
                  title={collapsed ? project.name : undefined}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text/x-nexus-project', project.id)
                    event.dataTransfer.effectAllowed = 'move'
                    setDragging(project.id)
                  }}
                  onDragEnd={() => setDragging(null)}
                  onKeyDown={(event) => onKeyDown(event, project.id)}
                >
                  <span
                    className="project-color"
                    style={{ backgroundColor: project.color || 'var(--color-text-muted)' }}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="project-name">{project.name}</span>}
                </Link>
              </ContextMenu>
            </li>
          )
        })}
      </ul>
      {actions.dialogs}
    </section>
  )
}
