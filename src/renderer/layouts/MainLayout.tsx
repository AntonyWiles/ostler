import React from 'react'
import { Outlet } from 'react-router-dom'
import { CommandPalette } from '../components/CommandPalette'
import { Sidebar } from '../components/Sidebar'
import { StatusBar } from '../components/StatusBar'
import './MainLayout.css'

export function MainLayout() {
  return (
    <div className="nexus-layout">
      <div className="nexus-layout-main">
        <Sidebar />
        <main className="nexus-content">
          <Outlet />
        </main>
      </div>
      <StatusBar />
      <CommandPalette />
    </div>
  )
}
