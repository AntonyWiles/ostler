import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CommandPalette } from '../components/CommandPalette'
import { Sidebar } from '../components/Sidebar'
import { StatusBar } from '../components/StatusBar'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { NewProjectWizard } from '../components/NewProjectWizard'
import { useNexus } from '../context/NexusContext'
import { homePath, inboxPath, projectPath, settingsPath, taskPath } from '../navigation/paths'
import { QuickAddProvider, useQuickAdd } from '../components/quick-add/QuickAddProvider'
import { useShortcuts } from '../navigation/shortcuts'
import { readLastProject } from '../navigation/last-view'
import { AgentActivityProvider } from './AgentActivity'
import { HelpProvider } from '../help/HelpProvider'
import './AppShell.css'

/** Below this window width the sidebar collapses to icons by itself. */
export const SIDEBAR_AUTO_COLLAPSE_WIDTH = 1000

const COLLAPSED_KEY = 'nexus.sidebar.collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true'
  } catch {
    return false // localStorage unavailable -- remembering is a convenience only
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed))
  } catch {
    // ignore -- see readCollapsed
  }
}

function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(() => window.innerWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH)
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return narrow
}

/**
 * The app shell: sidebar, content and status bar, with the command palette
 * and the app-wide shortcuts. Overlays portal to document.body, so they
 * stack above the status bar by z-index alone.
 */
export function AppShell() {
  return (
    <AgentActivityProvider>
      <QuickAddProvider>
        <HelpProvider>
          <Shell />
        </HelpProvider>
      </QuickAddProvider>
    </AgentActivityProvider>
  )
}

/**
 * "When Nexus starts: the last project" (Settings › General). Only the first
 * landing on Home moves, and only to a project that still exists and is not
 * archived.
 */
function useStartPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const initialPath = useRef(location.pathname)
  const currentPath = useRef(location.pathname)
  currentPath.current = location.pathname
  useEffect(() => {
    if (initialPath.current !== homePath() && initialPath.current !== '/') return
    let cancelled = false
    void (async () => {
      const config = await window.nexusAPI.getConfig()
      if (cancelled || !config.ok || config.value.ui.startPage !== 'lastProject') return
      // The person has already gone somewhere else.
      if (currentPath.current !== homePath()) return
      const lastId = readLastProject()
      const project = config.value.projects.find((p) => p.id === lastId && p.enabled)
      if (project) navigate(projectPath(project.id), { replace: true })
    })()
    return () => {
      cancelled = true
    }
  }, [])
}

function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { refreshProjects } = useNexus()
  useStartPage()
  const narrow = useNarrowWindow()
  const [collapsedSetting, setCollapsedSetting] = useState(readCollapsed)
  // In a narrow window the sidebar is collapsed unless the user opens it;
  // that choice lasts until the window is wide again.
  const [openWhileNarrow, setOpenWhileNarrow] = useState(false)
  useEffect(() => {
    if (!narrow) setOpenWhileNarrow(false)
  }, [narrow])
  const collapsed = narrow ? !openWhileNarrow : collapsedSetting
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)

  const toggleSidebar = () => {
    if (narrow) {
      setOpenWhileNarrow((open) => !open)
      return
    }
    setCollapsedSetting((was) => {
      writeCollapsed(!was)
      return !was
    })
  }

  const quickAdd = useQuickAdd()
  useShortcuts({
    palette: () => setPaletteOpen((open) => !open),
    settings: () => navigate(settingsPath()),
    sidebar: toggleSidebar,
    'go-home': () => navigate(homePath()),
    'go-inbox': () => navigate(inboxPath()),
    'quick-add': () => quickAdd.open(),
    // Outside a project; a project workspace handles Ctrl+N itself.
    'new-task': () => quickAdd.open()
  })

  // A clicked notification: main says what to open (P5.6).
  useEffect(
    () =>
      window.nexusAPI.onNavigate((request) => {
        navigate(
          request.kind === 'task' ? taskPath(request.projectId, request.taskId) : inboxPath()
        )
      }),
    [navigate]
  )

  return (
    <div className="nexus-shell">
      <div className="nexus-shell-main">
        <Sidebar
          collapsed={collapsed}
          onToggleCollapsed={toggleSidebar}
          onOpenPalette={() => setPaletteOpen(true)}
          onNewProject={() => setCreatingProject(true)}
        />
        <main className="nexus-content">
          {/* Keyed by route: a crashed page recovers when the user navigates
              away. A project workspace keeps its own boundary per view. */}
          <ErrorBoundary key={location.pathname.split('/').slice(0, 3).join('/')} scope="view">
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <StatusBar />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNewProject={() => setCreatingProject(true)}
      />
      {creatingProject && (
        <NewProjectWizard
          onClose={() => setCreatingProject(false)}
          onCreated={() => void refreshProjects()}
          onOpen={(project) => {
            setCreatingProject(false)
            navigate(projectPath(project.id))
          }}
        />
      )}
    </div>
  )
}
