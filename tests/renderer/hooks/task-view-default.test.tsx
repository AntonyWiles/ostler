// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { SavedView } from '@shared/ostler-api'
import { useTaskView } from '@renderer/hooks/useTaskFilters'
import { ToastProvider } from '@renderer/ui'
import { installOstlerApi } from '../fixtures/ostler-api'
import { fakeSavedViews } from '../fixtures/saved-views'

const named: SavedView = {
  id: 'v1',
  projectId: 'p1',
  name: 'Open releases',
  viewType: 'list',
  config: {
    filter: { match: 'all', conditions: [] },
    query: 'release',
    options: { hideDone: true }
  },
  position: 0,
  isDefault: false,
  createdAt: 1,
  updatedAt: 1
}

function renderTaskView() {
  const saved = fakeSavedViews([named])
  installOstlerApi(saved.api)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <ToastProvider>{children}</ToastProvider>
    </MemoryRouter>
  )
  const hook = renderHook(() => useTaskView('p1', 'list', { normalize: () => ({}) }), { wrapper })
  return { saved, result: hook.result }
}

describe('the default view after Set as default', () => {
  it('keeps no search text and still writes a change back to an earlier state', async () => {
    const { saved, result } = renderTaskView()
    await waitFor(() => expect(result.current.loaded).toBe(true))
    act(() => result.current.setHideDone(false))
    act(() => result.current.selectView('v1'))
    expect(result.current.query).toBe('release')
    await act(() => result.current.setAsDefault())
    expect(saved.defaultOf('p1', 'list')?.config.query).toBe('')
    act(() => result.current.selectView(null))
    expect(result.current.hideDone).toBe(true)
    act(() => result.current.setHideDone(false))
    await waitFor(() => expect(saved.defaultOf('p1', 'list')?.config.options.hideDone).toBe(false))
  })
})
