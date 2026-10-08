import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BRAND } from '@shared/brand'
import { useNexus } from '../context/NexusContext'
import { NewProjectWizard } from './NewProjectWizard'
import { Columns3, Hexagon, Icon, PanelLeftClose, PanelLeftOpen, Plus, Settings } from '../ui/icons'
import './Sidebar.css'

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const { projects, watcherStatus, refreshProjects } = useNexus()

  const isRunning = watcherStatus?.running ?? false

  return (
    <aside className={`nexus-sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="nexus-sidebar-header">
        <div className="nexus-sidebar-logo">
          {!collapsed && <span>{BRAND.name}</span>}
          <Icon icon={Hexagon} size="lg" className="logo-icon" />
        </div>
        <button
          type="button"
          className="nexus-sidebar-toggle"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
        >
          <Icon icon={collapsed ? PanelLeftOpen : PanelLeftClose} />
        </button>
      </div>

      <nav className="nexus-sidebar-nav">
        <Link
          to="/"
          className={`nexus-sidebar-link ${location.pathname === '/' ? 'active' : ''}`}
          title={collapsed ? 'Planning' : undefined}
          aria-label={collapsed ? 'Planning' : undefined}
        >
          <Icon icon={Columns3} className="icon" /> {!collapsed && 'Planning'}
        </Link>
      </nav>

      <div className="nexus-sidebar-divider" />

      <div className="nexus-sidebar-projects">
        {!collapsed && <h3 className="projects-title">Projects</h3>}
        <ul className="projects-list">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                to={`/project/${p.id}`}
                className={`nexus-sidebar-link project-link ${location.pathname === `/project/${p.id}` ? 'active' : ''}`}
                title={collapsed ? p.name : undefined}
                aria-label={collapsed ? p.name : undefined}
              >
                <span
                  className="project-color"
                  style={{ backgroundColor: p.color || 'var(--color-text-muted)' }}
                />
                {!collapsed && <span className="project-name">{p.name}</span>}
              </Link>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="nexus-sidebar-link nexus-sidebar-new-project"
          onClick={() => setCreatingProject(true)}
          title="New project"
          aria-label="New project"
        >
          <Icon icon={Plus} className="icon" /> {!collapsed && 'New project'}
        </button>
      </div>

      <div className="nexus-sidebar-divider" />

      <nav className="nexus-sidebar-nav">
        <Link
          to="/settings"
          className={`nexus-sidebar-link ${location.pathname === '/settings' ? 'active' : ''}`}
          title={collapsed ? 'Settings' : undefined}
          aria-label={collapsed ? 'Settings' : undefined}
        >
          <Icon icon={Settings} className="icon" /> {!collapsed && 'Settings'}
        </Link>
      </nav>

      <div className="nexus-sidebar-footer">
        <div className="watcher-status" title={isRunning ? 'Watching projects' : 'Watching paused'}>
          <span className={`status-dot ${isRunning ? 'running' : 'stopped'}`} />
          {!collapsed && <span>{isRunning ? 'Watching' : 'Paused'}</span>}
        </div>
      </div>

      {/* Portalled out of the sidebar: its width, overflow and transition would
          otherwise clip the full-window modal to the sidebar column. */}
      {creatingProject &&
        createPortal(
          <NewProjectWizard
            onClose={() => setCreatingProject(false)}
            onCreated={() => refreshProjects()}
            onOpen={(project) => {
              setCreatingProject(false)
              navigate(`/project/${project.id}`)
            }}
          />,
          document.body
        )}
    </aside>
  )
}
