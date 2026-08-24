import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { NexusProvider } from './context/NexusContext'
import { MainLayout } from './layouts/MainLayout'
import { DashboardView } from './views/DashboardView'
import { TimelineView } from './views/TimelineView'
import { AIChatView } from './views/AIChatView'
import { HermesAgentView } from './views/HermesAgentView'
import { SettingsView } from './views/SettingsView'
import { ProjectDetailView } from './views/ProjectDetailView'
import { PlanningView } from './views/PlanningView'

export function App() {
  return (
    <NexusProvider>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<MainLayout />}>
            <Route index element={<DashboardView />} />
            <Route path="timeline" element={<TimelineView />} />
            <Route path="planning" element={<PlanningView />} />
            <Route path="chat" element={<AIChatView />} />
            <Route path="agent" element={<HermesAgentView />} />
            <Route path="settings" element={<SettingsView />} />
            <Route path="project/:id" element={<ProjectDetailView />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </NexusProvider>
  )
}
