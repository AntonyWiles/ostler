// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AgentsSubTabNav,
  useAgentsSubTab
} from '@renderer/views/project-detail/agents/AgentsSubTabs'

function SubTabHarness({ projectId = 'project-one' }: { projectId?: string }) {
  const [activeSubTab, selectSubTab] = useAgentsSubTab(projectId)
  return <AgentsSubTabNav activeSubTab={activeSubTab} selectSubTab={selectSubTab} />
}

describe('AgentsSubTabs', () => {
  beforeEach(() => localStorage.clear())

  it('exposes one Tasks destination without a separate Queue tab', () => {
    render(<AgentsSubTabNav activeSubTab="tasks" selectSubTab={vi.fn()} />)

    expect(screen.getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Queue' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Tasks',
      'Workspace',
      'Blockers',
      'Settings'
    ])
  })

  it('routes legacy Queue bookmarks to the unified Tasks destination', () => {
    render(
      <MemoryRouter initialEntries={['/?section=queue']}>
        <SubTabHarness />
      </MemoryRouter>
    )

    expect(screen.getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'true')
  })

  it('routes a remembered Queue selection to the unified Tasks destination', () => {
    localStorage.setItem('nexus.lastAgentsSection.project-one', 'queue')
    render(
      <MemoryRouter>
        <SubTabHarness />
      </MemoryRouter>
    )

    expect(screen.getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'true')
  })
})
