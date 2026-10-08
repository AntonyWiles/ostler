import React, { Suspense, lazy, type ReactNode } from 'react'
import { MemoryRouter, Routes, Route, useSearchParams } from 'react-router-dom'
import { NexusProvider } from './context/NexusContext'
import { PeopleProvider } from './context/PeopleContext'
import { AppShell } from './shell/AppShell'
import { HomeView } from './views/home/HomeView'
import { ProjectWorkspace } from './views/workspace/ProjectWorkspace'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ThemeProvider } from './ui/theme/ThemeProvider'
import { AnnouncerProvider, ConfirmProvider, ToastProvider } from './ui'
import { FeaturesProvider } from './navigation/features'
import { LegacyRedirect } from './navigation/LegacyRedirect'
import { FirstRunGate } from './welcome/FirstRunGate'
import { lazyNamed } from './lib/lazy-named'
import { Spinner } from './ui'
import './styles/nexus-theme.css'

// The component gallery (/dev/ui) exists in development builds only: the
// dynamic import sits behind import.meta.env.DEV, so production drops it.
const UiGallery = import.meta.env.DEV
  ? lazy(() => import('./views/dev/UiGallery').then((module) => ({ default: module.UiGallery })))
  : null

// Home and the project workspace load with the app; the other pages load
// when first opened (P9.1). Settings and the user guide are the big ones.
const SettingsView = lazyNamed(() => import('./views/SettingsView'), 'SettingsView')
const InboxView = lazyNamed(() => import('./views/inbox/InboxView'), 'InboxView')
const SearchView = lazyNamed(() => import('./views/search/SearchView'), 'SearchView')
const HelpView = lazyNamed(() => import('./views/help/HelpView'), 'HelpView')

/** A page that loads on first use, with a spinner while it does. */
function Page({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="nexus-workspace-loading">
          <Spinner label="Loading" />
        </div>
      }
    >
      {children}
    </Suspense>
  )
}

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
  return searchParams.has('tab') ? (
    <LegacyRedirect />
  ) : (
    <Page>
      <SettingsView />
    </Page>
  )
}

export function App() {
  return (
    <ErrorBoundary scope="app">
      <ThemeProvider>
        <AnnouncerProvider>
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
                            <Route
                              path="inbox"
                              element={
                                <Page>
                                  <InboxView />
                                </Page>
                              }
                            />
                            <Route
                              path="search"
                              element={
                                <Page>
                                  <SearchView />
                                </Page>
                              }
                            />
                            <Route path="projects/:projectId/*" element={<ProjectWorkspace />} />
                            <Route
                              path="help"
                              element={
                                <Page>
                                  <HelpView />
                                </Page>
                              }
                            />
                            <Route
                              path="help/:page"
                              element={
                                <Page>
                                  <HelpView />
                                </Page>
                              }
                            />
                            <Route path="settings" element={<SettingsIndex />} />
                            <Route
                              path="settings/:section"
                              element={
                                <Page>
                                  <SettingsView />
                                </Page>
                              }
                            />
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
        </AnnouncerProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
