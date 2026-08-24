import React, { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useNexus } from '../context/NexusContext'
import './Sidebar.css'

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()
  const { projects, watcherStatus } = useNexus()

  const isRunning = watcherStatus?.running ?? false

  return (
    <aside className={`nexus-sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="nexus-sidebar-header">
        <div className="nexus-sidebar-logo">
          {!collapsed && <span>NEXUS</span>}
          <span className="logo-icon">⬡</span>
        </div>
        <button className="nexus-sidebar-toggle" onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? '→' : '←'}
        </button>
      </div>

      <nav className="nexus-sidebar-nav">
        <Link to="/" className={`nexus-sidebar-link ${location.pathname === '/' ? 'active' : ''}`}>
          <span className="icon">📊</span> {!collapsed && 'Dashboard'}
        </Link>
        <Link
          to="/timeline"
          className={`nexus-sidebar-link ${location.pathname === '/timeline' ? 'active' : ''}`}
        >
          <span className="icon">📋</span> {!collapsed && 'Timeline'}
        </Link>
        <Link
          to="/planning"
          className={`nexus-sidebar-link ${location.pathname === '/planning' ? 'active' : ''}`}
        >
          <span className="icon">◇</span> {!collapsed && 'Planning'}
        </Link>
        <Link
          to="/chat"
          className={`nexus-sidebar-link ${location.pathname === '/chat' ? 'active' : ''}`}
        >
          <span className="icon">🤖</span> {!collapsed && 'AI Chat'}
        </Link>
        <Link
          to="/agent"
          className={`nexus-sidebar-link ${location.pathname === '/agent' ? 'active' : ''}`}
        >
          <span className="icon">🛰️</span> {!collapsed && 'Agent'}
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
              >
                <span className="project-color" style={{ backgroundColor: p.color || '#ccc' }} />
                {!collapsed && <span className="project-name">{p.name}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <div className="nexus-sidebar-divider" />

      <nav className="nexus-sidebar-nav">
        <Link
          to="/settings"
          className={`nexus-sidebar-link ${location.pathname === '/settings' ? 'active' : ''}`}
        >
          <span className="icon">⚙️</span> {!collapsed && 'Settings'}
        </Link>
      </nav>

      <div className="nexus-sidebar-footer">
        <div className="watcher-status">
          <span className={`status-dot ${isRunning ? 'running' : 'stopped'}`} />
          {!collapsed && <span>{isRunning ? 'Watching' : 'Paused'}</span>}
        </div>
      </div>
    </aside>
  )
}
