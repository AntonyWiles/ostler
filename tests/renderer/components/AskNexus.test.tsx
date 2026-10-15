// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AskNexusAnswer,
  AskNexusOptions,
  AskNexusProgress,
  RendererProject
} from '@shared/nexus-api'
import { AskNexusProvider } from '@renderer/components/ask-nexus/AskNexusProvider'
import { CommandPalette } from '@renderer/components/CommandPalette'
import { SearchView } from '@renderer/views/search/SearchView'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { installNexusApi } from '../fixtures/nexus-api'

const projects = [
  { id: 'alpha', name: 'Alpha launch', color: '#3b82f6', enabled: true, path: null }
] as unknown as RendererProject[]

vi.mock('@renderer/context/NexusContext', () => ({
  useNexus: () => ({ projects })
}))

const ANSWER: AskNexusAnswer = {
  askId: 'x',
  answer: 'We chose grey tiles [1], and the tiler starts on line 12 of the plan [2].',
  sources: [
    {
      number: 1,
      type: 'decision',
      projectId: 'alpha',
      id: 'd1',
      title: 'Bathroom tiles',
      workItemId: null
    },
    {
      number: 2,
      type: 'file',
      projectId: 'alpha',
      id: 'docs/plan.md',
      title: 'docs/plan.md',
      workItemId: null,
      path: 'docs/plan.md',
      startLine: 7,
      endLine: 17
    }
  ],
  sourcesCut: false,
  filesCutShort: false
}

function Where() {
  const location = useLocation()
  return <span data-testid="where">{location.pathname + location.search}</span>
}

let progressListener: ((progress: AskNexusProgress) => void) | null = null

function setup({
  ai = true,
  entry = '/home',
  view = 'palette' as 'palette' | 'search',
  askNexus = vi.fn(async (_id: string, _question: string, _options: AskNexusOptions) => ({
    ok: true as const,
    value: ANSWER
  }))
} = {}) {
  const cancelAskNexus = vi.fn(async () => ({ ok: true as const, value: undefined }))
  installNexusApi({
    search: async () => ({ ok: true, value: [] }),
    listSavedViews: async () => ({ ok: true, value: [] }),
    askNexus,
    cancelAskNexus,
    onAskNexusProgress: (callback: (progress: AskNexusProgress) => void) => {
      progressListener = callback
      return () => {
        progressListener = null
      }
    }
  })
  render(
    <MemoryRouter initialEntries={[entry]}>
      <StaticFeaturesProvider value={{ ai, agents: false }}>
        <AskNexusProvider>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  {view === 'palette' ? (
                    <CommandPalette open onOpenChange={vi.fn()} onNewProject={vi.fn()} />
                  ) : (
                    <SearchView />
                  )}
                  <Where />
                </>
              }
            />
          </Routes>
        </AskNexusProvider>
      </StaticFeaturesProvider>
    </MemoryRouter>
  )
  return { askNexus, cancelAskNexus }
}

describe('Ask Nexus', () => {
  Element.prototype.scrollIntoView = vi.fn()
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    progressListener = null
  })

  it('opens from the command palette and answers with links to its sources', async () => {
    const { askNexus } = setup()
    fireEvent.change(screen.getByRole('combobox', { name: 'Command palette search' }), {
      target: { value: 'ask' }
    })
    fireEvent.click(await screen.findByRole('option', { name: /Ask Nexus…/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Ask Nexus' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Question' }), {
      target: { value: 'What about the tiles?' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask' }))

    expect(askNexus).toHaveBeenCalledWith(expect.any(String), 'What about the tiles?', {
      searchFiles: true
    })
    const cite = await within(dialog).findByRole('button', {
      name: 'Open source 1: Bathroom tiles'
    })
    expect(within(dialog).getByText('docs/plan.md, lines 7 to 17')).toBeTruthy()
    fireEvent.click(cite)
    expect(screen.getByTestId('where').textContent).toBe('/projects/alpha/decisions?decision=d1')
    expect(screen.queryByRole('dialog', { name: 'Ask Nexus' })).toBeNull()
  })

  it('opens a file source at its lines in the Files tab', async () => {
    setup()
    fireEvent.change(screen.getByRole('combobox', { name: 'Command palette search' }), {
      target: { value: 'ask' }
    })
    fireEvent.click(await screen.findByRole('option', { name: /Ask Nexus…/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Ask Nexus' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Question' }), {
      target: { value: 'tiles' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask' }))
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Open source 2: docs/plan.md' })
    )
    expect(screen.getByTestId('where').textContent).toBe(
      '/projects/alpha/files?file=docs%2Fplan.md&line=7'
    )
  })

  it("takes Search's words from the button beside its box", async () => {
    const { askNexus } = setup({ view: 'search', entry: '/search?q=grant' })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Nexus' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ask Nexus' })
    expect(
      (within(dialog).getByRole('textbox', { name: 'Question' }) as HTMLInputElement).value
    ).toBe('grant')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask' }))
    expect(askNexus).toHaveBeenCalledWith(expect.any(String), 'grant', { searchFiles: true })
    expect(await within(dialog).findByRole('button', { name: /Open source 1/ })).toBeTruthy()
  })

  it('shows the progress line, and Stop cancels the ask', async () => {
    const askNexus = vi.fn(
      (_id: string, _question: string, _options: AskNexusOptions) => new Promise<never>(() => {})
    )
    const { cancelAskNexus } = setup({ view: 'search', entry: '/search?q=tiles', askNexus })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Nexus' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ask Nexus' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask' }))
    const askId = askNexus.mock.calls[0][0]

    act(() => progressListener?.({ askId, stage: 'searching', projectCount: 4 }))
    expect(within(dialog).getByRole('status').textContent).toBe('Searching 4 projects…')
    act(() => progressListener?.({ askId, stage: 'writing', projectCount: 4 }))
    expect(within(dialog).getByRole('status').textContent).toBe('Writing the answer…')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
    expect(cancelAskNexus).toHaveBeenCalledWith(askId)
    expect(within(dialog).queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(within(dialog).getByText("Stopped. Ask again when you're ready.")).toBeTruthy()
  })

  it('remembers the Search file contents switch', async () => {
    const { askNexus } = setup({ view: 'search', entry: '/search?q=tiles' })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Nexus' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ask Nexus' })
    const toggle = within(dialog).getByRole('switch', { name: /Search file contents/ })
    expect((toggle as HTMLInputElement).checked).toBe(true)
    fireEvent.click(toggle)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask' }))
    expect(askNexus).toHaveBeenCalledWith(expect.any(String), 'tiles', { searchFiles: false })
    expect(localStorage.getItem('nexus.askNexus.searchFiles')).toBe('false')
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: /Open source 1/ })).toBeTruthy()
    )
  })

  it('is hidden while Nexus AI is off', async () => {
    setup({ ai: false, view: 'search', entry: '/search?q=tiles' })
    expect(screen.queryByRole('button', { name: 'Ask Nexus' })).toBeNull()
  })

  it('is not in the palette while Nexus AI is off', async () => {
    setup({ ai: false })
    fireEvent.change(screen.getByRole('combobox', { name: 'Command palette search' }), {
      target: { value: 'ask' }
    })
    await waitFor(() => expect(screen.queryByRole('option', { name: /Ask Nexus/ })).toBeNull())
  })
})
