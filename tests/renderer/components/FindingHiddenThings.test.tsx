// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { InterfaceLevel } from '@shared/interface-level'
import type { RendererProject } from '@shared/nexus-api'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import { CommandPalette } from '@renderer/components/CommandPalette'
import { SettingsView } from '@renderer/views/SettingsView'
import { ConfirmProvider, ToastProvider } from '@renderer/ui'
import { installNexusApi, RENDERER_DEFAULT_CONFIG } from '../fixtures/nexus-api'

/** How much to show: what the level hides is still found by search, and still opens. */

const projects: RendererProject[] = [
  {
    id: 'alpha',
    name: 'Alpha launch',
    path: null,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: 0,
    lastActivity: null,
    hasAutomationToken: false
  } as RendererProject
]

vi.mock('@renderer/context/NexusContext', () => ({
  useNexus: () => ({ projects, refreshProjects: async () => {}, watcherStatus: null })
}))

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

function renderPalette(level: InterfaceLevel, path = '/projects/alpha/board') {
  installNexusApi({
    search: async () => ({ ok: true, value: [] }),
    listSavedViews: async () => ({ ok: true, value: [] })
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <StaticInterfaceLevelProvider level={level}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <CommandPalette open onOpenChange={vi.fn()} onNewProject={vi.fn()} />
                <Where />
              </>
            }
          />
        </Routes>
      </StaticInterfaceLevelProvider>
    </MemoryRouter>
  )
  return screen.getByRole('combobox', { name: 'Command palette search' })
}

describe('the command palette at each level', () => {
  Element.prototype.scrollIntoView = vi.fn()

  it('does not list a hidden view until it is searched for', () => {
    renderPalette('essentials')
    expect(screen.getByRole('option', { name: /^Board/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /^Timeline/ })).toBeNull()
  })

  it('finds a hidden view by name, says its level, and opens it', () => {
    const search = renderPalette('essentials')
    fireEvent.change(search, { target: { value: 'timeline' } })
    const option = screen
      .getAllByRole('option')
      .find((entry) => /^Timeline/.test(entry.textContent ?? ''))
    expect(option).toBeTruthy()
    expect(within(option!).getByText('In Standard')).toBeTruthy()
    fireEvent.click(option!)
    expect(screen.getByTestId('where').textContent).toBe('/projects/alpha/timeline')
  })

  it('finds a hidden settings section, marked with its level', () => {
    const search = renderPalette('essentials')
    fireEvent.change(search, { target: { value: 'advanced' } })
    const option = screen.getByRole('option', { name: /Settings: Advanced/ })
    expect(within(option).getByText('In Everything')).toBeTruthy()
    fireEvent.click(option)
    expect(screen.getByTestId('where').textContent).toBe('/settings/advanced')
  })

  it('marks nothing at Everything', () => {
    const search = renderPalette('everything')
    fireEvent.change(search, { target: { value: 'timeline' } })
    expect(screen.queryByText(/^In (Standard|Everything)$/)).toBeNull()
  })
})

describe('a hidden settings section opened by path', () => {
  function renderSettings(level: InterfaceLevel, section: string, onChange = vi.fn()) {
    installNexusApi({
      getConfig: async () => ({ ok: true, value: structuredClone(RENDERER_DEFAULT_CONFIG) })
    })
    render(
      <ToastProvider>
        <ConfirmProvider>
          <StaticInterfaceLevelProvider level={level} onChange={onChange}>
            <MemoryRouter initialEntries={[`/settings/${section}`]}>
              <Routes>
                <Route path="/settings/:section" element={<SettingsView />} />
              </Routes>
            </MemoryRouter>
          </StaticInterfaceLevelProvider>
        </ConfirmProvider>
      </ToastProvider>
    )
    return onChange
  }

  it('lists only what the level offers in the navigation', async () => {
    renderSettings('essentials', 'general')
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual(['General', 'Projects', 'People', 'Notifications', 'Data', 'About'])
  })

  it('opens it, says where it lives, and shows that level on request', async () => {
    const onChange = renderSettings('essentials', 'advanced')
    expect(await screen.findByRole('heading', { level: 2, name: 'Advanced' })).toBeTruthy()
    expect(screen.getByText('Advanced is part of Everything')).toBeTruthy()
    // The open section joins the navigation while it is open.
    const nav = screen.getByRole('navigation', { name: 'Settings sections' })
    expect(within(nav).getByRole('link', { name: 'Advanced' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Show Everything' }))
    expect(onChange).toHaveBeenCalledWith('everything')
  })
})
