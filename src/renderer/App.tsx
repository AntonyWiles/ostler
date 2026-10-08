import React, { Suspense, lazy } from 'react'
import { MemoryRouter, Routes, Route, useSearchParams } from 'react-router-dom'
import { NexusProvider } from './context/NexusContext'
import { PeopleProvider } from './context/PeopleContext'
import { AppShell } from './shell/AppShell'
import { SettingsView } from './views/SettingsView'
import { HomeView } from './views/home/HomeView'
import { InboxView } from './views/inbox/InboxView'
import { SearchView } from './views/search/SearchView'
import { HelpView } from './views/help/HelpView'
import { ProjectWorkspace } from './views/workspace/ProjectWorkspace'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ThemeProvider } from './ui/theme/ThemeProvider'
import { ConfirmProvider, ToastProvider } from './ui'
import { FeaturesProvider } from './navigation/features'
import { LegacyRedirect } from './navigation/LegacyRedirect'
import { FirstRunGate } from './welcome/FirstRunGate'
import './styles/nexus-theme.css'

// The component gallery (/dev/ui) exists in development builds only: the
// dynamic import sits behind import.meta.env.DEV, so production drops it.
const UiGallery = import.meta.env.DEV
  ? lazy(() => import('./views/dev/UiGallery').then((module) => ({ default: module.UiGallery })))
  : null

/**
 * Where the app opens: `/` (which goes to Home), or the internal path in the
 * page's hash (`index.html#/projects/…`). The hash is how the end-to-end
 * tests open an old link, and where P8.2's deep links can land.
 */
function startPath(): string {
  const hash = window.location.hash.slice(1)
  return hash.startsWith('/') ? hash : '/'
}

/** `/settings`, or an old `/settings?tab=…` link. */
function SettingsIndex() {
  const [searchParams] = useSearchParams()
  return searchParams.has('tab') ? <LegacyRedirect /> : <SettingsView />
}

export function App() {
  return (
    <ErrorBoundary scope="app">
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <NexusProvider>
              <FeaturesProvider>
                <PeopleProvider>
                  <MemoryRouter initialEntries={[startPath()]}>
                    <FirstRunGate>
                      <Routes>
                        <Route path="/" element={<AppShell />}>
                          {/* Paths from information-architecture.md, "Routes". */}
                          <Route path="home" element={<HomeView />} />
                          <Route path="inbox" element={<InboxView />} />
                          <Route path="search" element={<SearchView />} />
                          <Route path="projects/:projectId/*" element={<ProjectWorkspace />} />
                          <Route path="help" element={<HelpView />} />
                          <Route path="help/:page" element={<HelpView />} />
                          <Route path="settings" element={<SettingsIndex />} />
                          <Route path="settings/:section" element={<SettingsView />} />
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
                          {/* `/` and the old paths, until P10.1. */}
                          <Route index element={<LegacyRedirect />} />
                          <Route path="project/:id" element={<LegacyRedirect />} />
                          <Route path="*" element={<LegacyRedirect />} />
                        </Route>
                      </Routes>
                    </FirstRunGate>
                  </MemoryRouter>
                </PeopleProvider>
              </FeaturesProvider>
            </NexusProvider>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
