// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RendererProject } from '@shared/ostler-api'
import type { ProjectArea } from '@shared/project-areas'
import { Sidebar } from '@renderer/components/Sidebar'
import { ToastProvider } from '@renderer/ui/Toast'
import { installOstlerApi } from '../fixtures/ostler-api'

function project(
  id: string,
  name: string,
  areaId: string | null = null,
  parentProjectId: string | null = null
): RendererProject {
  return {
    id,
    name,
    path: null,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: 0,
    lastActivity: null,
    hasAutomationToken: false,
    areaId,
    parentProjectId,
    icon: null
  } as RendererProject
}

const refreshProjects = vi.fn(async () => {})
let projects: RendererProject[] = []
let areas: ProjectArea[] = []

vi.mock('@renderer/context/OstlerContext', () => ({
  useOstler: () => ({ projects, areas, refreshProjects })
}))

function renderSidebar() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/home']}>
        <Sidebar
          collapsed={false}
          onToggleCollapsed={() => {}}
          onOpenPalette={() => {}}
          onNewProject={() => {}}
        />
      </MemoryRouter>
    </ToastProvider>
  )
}

const region = () => screen.getByRole('region', { name: 'Projects' })

describe('Nested projects in the sidebar (MOP-32)', () => {
  beforeEach(() => {
    refreshProjects.mockClear()
    areas = [
      { id: 'home', name: 'Home' },
      { id: 'work', name: 'Work' }
    ]
  })

  it('shows a sub-project indented under its parent, in its parent’s area', () => {
    projects = [
      project('desk', 'Desk', 'work', 'house'),
      project('house', 'House', 'home'),
      project('report', 'Report', 'work')
    ]
    installOstlerApi()
    renderSidebar()
    const home = within(region()).getByRole('list', { name: 'Home' })
    const links = [...home.querySelectorAll('a')].map((link) => link.textContent)
    expect(links).toEqual(['House', 'Desk'])
    expect(within(home).getByRole('link', { name: 'Desk' }).closest('li')).toHaveClass('is-nested')
  })

  it('moves a project into another, and back out, from its menu', async () => {
    projects = [project('house', 'House', 'home'), project('garden', 'Garden', 'home')]
    const updateProject = vi.fn(async (id: string, updates: object) => ({
      ok: true as const,
      value: { ...projects.find((entry) => entry.id === id)!, ...updates }
    }))
    installOstlerApi({ updateProject })
    const { unmount } = renderSidebar()
    fireEvent.contextMenu(within(region()).getByRole('link', { name: 'Garden' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'House' }))
    await waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith('garden', { parentProjectId: 'house' })
    )
    expect(refreshProjects).toHaveBeenCalled()
    unmount()

    projects = [project('house', 'House', 'home'), project('garden', 'Garden', 'home', 'house')]
    renderSidebar()
    fireEvent.contextMenu(within(region()).getByRole('link', { name: 'Garden' }))
    expect(screen.queryByRole('menuitem', { name: 'Home' })).toBeNull()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move out of House' }))
    await waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith('garden', { parentProjectId: null })
    )
  })
})
