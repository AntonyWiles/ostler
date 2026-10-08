// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { RendererProject } from '@shared/nexus-api'
import { CommandPalette, Highlight } from '@renderer/components/CommandPalette'
import { installNexusApi } from '../fixtures/nexus-api'

const projects = [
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
  useNexus: () => ({ projects })
}))

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

function renderPalette(onOpenChange = vi.fn()) {
  installNexusApi({
    getPlanningWorkItems: async () => ({ ok: true, value: [] }),
    listLibraryItems: async () => ({ ok: true, value: [] })
  })
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <CommandPalette open onOpenChange={onOpenChange} onNewProject={vi.fn()} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  )
  return onOpenChange
}

describe('CommandPalette', () => {
  // jsdom has no layout, so no scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn()

  it('is a dialog with a search field and a grouped list of results', () => {
    renderPalette()
    const dialog = screen.getByRole('dialog', { name: 'Command palette' })
    expect(within(dialog).getByRole('combobox', { name: 'Command palette search' })).toBeTruthy()
    const list = within(dialog).getByRole('listbox', { name: 'Results' })
    expect(within(list).getByText('Go to')).toBeTruthy()
    expect(within(list).getByRole('option', { name: /Alpha launch/ })).toBeTruthy()
  })

  it('shows the shortcut for an entry that has one', () => {
    renderPalette()
    const settings = screen.getByRole('option', { name: /^Settings Ctrl plus ,$/ })
    expect(settings.querySelector('kbd')).not.toBeNull()
  })

  it('marks what matched the search and opens the result on Enter', () => {
    const onOpenChange = renderPalette()
    const search = screen.getByRole('combobox', { name: 'Command palette search' })
    fireEvent.change(search, { target: { value: 'alpha' } })

    const option = screen.getAllByRole('option')[0]
    expect(option.querySelector('mark')?.textContent).toBe('Alpha')

    fireEvent.keyDown(search, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/projects/alpha')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('moves the active result with the arrow keys', () => {
    renderPalette()
    const search = screen.getByRole('combobox', { name: 'Command palette search' })
    const first = screen.getAllByRole('option')[0]
    expect(first.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    expect(search.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id)
  })
})

describe('Highlight', () => {
  it('marks every case-insensitive match', () => {
    const { container } = render(<Highlight text="Board and board" needle="BOARD" />)
    expect([...container.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'Board',
      'board'
    ])
  })
})
