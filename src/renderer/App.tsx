import React, { Suspense, lazy } from 'react'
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

// The component gallery (/dev/ui) exists in development builds only: the
// dynamic import sits behind import.meta.env.DEV, so production drops it.
const UiGallery = import.meta.env.DEV
  ? lazy(() => import('./views/dev/UiGallery').then((module) => ({ default: module.UiGallery })))
  : null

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
                    {UiGallery && (
                      <Route
                        path="dev/ui"
                        element={
                          <Suspense fallback={null}>
                            <UiGallery />
                          </Suspense>
                        }
                      />
                    )}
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
