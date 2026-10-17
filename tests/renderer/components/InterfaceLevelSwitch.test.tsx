// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { InterfaceLevel } from '@shared/interface-level'
import type { RendererProject } from '@shared/nexus-api'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import {
  InterfaceLevelChoices,
  SidebarLevelSwitch
} from '@renderer/components/InterfaceLevelSwitch'
import { Sidebar } from '@renderer/components/Sidebar'
import { CommandPalette } from '@renderer/components/CommandPalette'
import { installNexusApi } from '../fixtures/nexus-api'

const projects: RendererProject[] = []

vi.mock('@renderer/context/NexusContext', () => ({
  useNexus: () => ({ projects, refreshProjects: async () => {} })
}))

function withLevel(level: InterfaceLevel, onChange = vi.fn(), ui: React.ReactNode) {
  render(
    <MemoryRouter initialEntries={['/home']}>
      <StaticInterfaceLevelProvider level={level} onChange={onChange}>
        {ui}
      </StaticInterfaceLevelProvider>
    </MemoryRouter>
  )
  return onChange
}

describe('the How much to show switch', () => {
  Element.prototype.scrollIntoView = vi.fn()

  it('says the level in the sidebar and opens the three choices', () => {
    installNexusApi()
    const onChange = withLevel('essentials', vi.fn(), <SidebarLevelSwitch collapsed={false} />)
    const button = screen.getByRole('button', { name: 'Showing: Essentials' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)

    const panel = screen.getByRole('dialog', { name: 'How much to show' })
    const choices = within(panel).getAllByRole('radio')
    expect(choices.map((radio) => radio.getAttribute('value'))).toEqual([
      'essentials',
      'standard',
      'everything'
    ])
    expect(within(panel).getByRole('radio', { name: /Essentials/ })).toBeChecked()
    // Each choice says what it shows, and that nothing is deleted.
    expect(within(panel).getByText(/Every view, tool and setting/)).toBeVisible()
    expect(within(panel).getByText(/Nothing you've made is deleted/)).toBeVisible()

    fireEvent.click(within(panel).getByRole('radio', { name: /Everything/ }))
    expect(onChange).toHaveBeenCalledWith('everything')
  })

  it('is an icon with a name in the collapsed sidebar', () => {
    installNexusApi()
    withLevel('standard', vi.fn(), <SidebarLevelSwitch collapsed />)
    expect(screen.getByRole('button', { name: 'Showing: Standard' })).toBeVisible()
  })

  it('offers the same choices in Settings', () => {
    installNexusApi()
    const onChange = withLevel(
      'everything',
      vi.fn(),
      <InterfaceLevelChoices name="test" legend="Show" />
    )
    const group = screen.getByRole('group', { name: 'Show' })
    expect(within(group).getByRole('radio', { name: /Everything/ })).toBeChecked()
    fireEvent.click(within(group).getByRole('radio', { name: /Standard/ }))
    expect(onChange).toHaveBeenCalledWith('standard')
  })

  it('sits in the sidebar just above Settings, and the sidebar follows the level', () => {
    installNexusApi()
    withLevel(
      'essentials',
      vi.fn(),
      <Sidebar
        collapsed={false}
        onToggleCollapsed={() => {}}
        onOpenPalette={() => {}}
        onNewProject={() => {}}
      />
    )
    const main = screen.getByRole('navigation', { name: 'Main' })
    // My work is part of Standard.
    expect(within(main).queryByRole('link', { name: 'My work' })).toBeNull()
    expect(within(main).getByRole('link', { name: 'Inbox' })).toBeVisible()
    const end = screen.getByRole('navigation', { name: 'More' })
    const controls = end.querySelectorAll('a, button')
    expect(controls[0]).toHaveAccessibleName('Showing: Essentials')
    expect(within(end).getByRole('link', { name: 'Settings' })).toBeVisible()
  })

  it('changes the level from the command palette', () => {
    installNexusApi({ listSavedViews: async () => ({ ok: true, value: [] }) })
    const onOpenChange = vi.fn()
    const onChange = withLevel(
      'essentials',
      vi.fn(),
      <CommandPalette open onOpenChange={onOpenChange} onNewProject={vi.fn()} />
    )
    expect(screen.queryByRole('option', { name: /^Show Essentials/ })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /^Show Everything/ }))
    expect(onChange).toHaveBeenCalledWith('everything')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
