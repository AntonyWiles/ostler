import React from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { CommandPalette } from '../components/CommandPalette'
import { Sidebar } from '../components/Sidebar'
import { StatusBar } from '../components/StatusBar'
import { ErrorBoundary } from '../components/ErrorBoundary'
import './MainLayout.css'

export function MainLayout() {
  const location = useLocation()
  return (
    <div className="nexus-layout">
      <div className="nexus-layout-main">
        <Sidebar />
        <main className="nexus-content">
          {/* Keyed by route: a crashed view recovers when the user navigates away. */}
          <ErrorBoundary key={location.pathname} scope="view">
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <StatusBar />
      <CommandPalette />
    </div>
  )
}
