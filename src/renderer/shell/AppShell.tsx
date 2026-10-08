import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CommandPalette } from '../components/CommandPalette'
import { Sidebar } from '../components/Sidebar'
import { StatusBar } from '../components/StatusBar'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { NewProjectWizard } from '../components/NewProjectWizard'
import { useNexus } from '../context/NexusContext'
import { homePath, projectPath, settingsPath } from '../navigation/paths'
import { useShortcuts } from '../navigation/shortcuts'
import { AgentActivityProvider } from './AgentActivity'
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
      <Shell />
    </AgentActivityProvider>
  )
}

function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { refreshProjects } = useNexus()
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

  useShortcuts({
    palette: () => setPaletteOpen((open) => !open),
    settings: () => navigate(settingsPath()),
    sidebar: toggleSidebar,
    'go-home': () => navigate(homePath())
  })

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
