import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { NexusProvider } from './context/NexusContext'
import { MainLayout } from './layouts/MainLayout'
import { SettingsView } from './views/SettingsView'
import { ProjectDetailView } from './views/ProjectDetailView'
import { PlanningView } from './views/PlanningView'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ThemeProvider } from './ui/theme/ThemeProvider'
import { ConfirmProvider, ToastProvider } from './ui'
import './styles/nexus-theme.css'

export function App() {
  return (
    <ErrorBoundary scope="app">
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <NexusProvider>
              <MemoryRouter>
                <Routes>
                  <Route path="/" element={<MainLayout />}>
                    <Route index element={<PlanningView />} />
                    <Route path="settings" element={<SettingsView />} />
                    <Route path="project/:id" element={<ProjectDetailView />} />
                  </Route>
                </Routes>
              </MemoryRouter>
            </NexusProvider>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
