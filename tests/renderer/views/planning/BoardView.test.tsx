// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { BoardView } from '@renderer/views/planning/BoardView'
import { COLUMNS, type PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { ConfirmProvider } from '@renderer/ui'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'
import type {
  PlanningBoardPreset,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'

function makeWorkItem(id: string, status: PlanningWorkItemStatus): PlanningWorkItem {
  return {
    id,
    projectId: 'proj-1',
    milestoneId: null,
    title: `Item ${id}`,
    description: '',
    status,
    priority: 'medium',
    labels: [],
    acceptanceCriteria: [],
    dependencyIds: [],
    targetDate: null,
    startDate: null,
    assigneeId: null,
    estimate: null,
    checkedCriteria: [],
    origin: 'human',
    linkedHarnessTaskId: null,
    autoQueue: false,
    parentWorkItemId: null,
    taskCode: '',
    phaseCode: '',
    phaseName: '',
    subtaskPhaseNumber: null,
    subtaskPhaseName: '',
    verificationStatus: 'unverified',
    verifiedBy: null,
    verifiedAt: null,
    verificationNotes: '',
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
}

// The real workspace, loaded with these items, so columns, counts and filters come from the
// same code the app runs.
const createMockWorkspace = async (
  items: PlanningWorkItem[],
  overrides: Partial<PlanningWorkspace> = {}
): Promise<PlanningWorkspace> => {
  const base = await renderPlanningWorkspace({
    projectId: 'proj-1',
    api: { getPlanningWorkItems: async () => ({ ok: true, value: items }) }
  })
  return withWorkspace(base, overrides)
}

const withFeatures = (ui: ReactElement, agents = false) => (
  <ConfirmProvider>
    <StaticFeaturesProvider value={{ agents, ai: false }}>{ui}</StaticFeaturesProvider>
  </ConfirmProvider>
)

const column = (status: PlanningWorkItemStatus) =>
  document.querySelector(`.nexus-planning-column--${status}`) as HTMLElement

describe('BoardView columns', () => {
  it('heads each column with its status word and a plain count when no WIP limit is set', async () => {
    const ws = await createMockWorkspace([makeWorkItem('1', 'active'), makeWorkItem('2', 'active')])
    render(<BoardView ws={ws} />)

    const active = within(column('active'))
    expect(active.getByRole('heading', { name: 'In progress' })).toBeTruthy()
    expect(
      active.getByRole('button', { name: /^2 tasks; click to edit WIP limit/ })
    ).toHaveTextContent('2')
    expect(active.getByRole('button', { name: 'New task in In progress' })).toBeTruthy()
  })

  it('says so in one muted line when a column is empty', async () => {
    const ws = await createMockWorkspace([makeWorkItem('1', 'active')])
    render(<BoardView ws={ws} />)
    expect(within(column('done')).getByText('No tasks')).toBeTruthy()
  })

  it('opens a new task in the column it was asked from', async () => {
    const openWorkItemCreate = vi.fn()
    const ws = await createMockWorkspace([], { openWorkItemCreate })
    render(<BoardView ws={ws} />)
    fireEvent.click(screen.getByRole('button', { name: 'New task in Ready' }))
    expect(openWorkItemCreate).toHaveBeenCalledWith('ready', '')
  })

  it('displays count / limit and does not warn when under the limit', async () => {
    const ws = await createMockWorkspace([makeWorkItem('1', 'active')], {
      wipLimits: { active: 3 }
    })
    render(<BoardView ws={ws} />)

    const control = screen.getByRole('button', { name: /1 of 3/ })
    expect(control).toHaveTextContent('1 / 3')
    expect(control.className).not.toContain('is-over')
  })

  it('shows a non-blocking warning when the column exceeds its WIP limit, without preventing drop', async () => {
    const items = [
      makeWorkItem('1', 'active'),
      makeWorkItem('2', 'active'),
      makeWorkItem('3', 'active')
    ]
    const dropWorkItem = vi.fn()
    const ws = await createMockWorkspace(items, { wipLimits: { active: 2 }, dropWorkItem })
    render(<BoardView ws={ws} />)

    const control = screen.getByRole('button', { name: /3 of 2 tasks, over WIP limit/ })
    expect(control).toHaveTextContent('3 / 2')
    expect(control.className).toContain('is-over')

    // Dragging another item onto the already-over-limit column is still allowed (advisory only).
    const dataTransfer = { getData: () => 'item-4', setData: vi.fn(), dropEffect: '' }
    fireEvent.drop(column('active'), { dataTransfer })

    expect(dropWorkItem).toHaveBeenCalledWith('active', undefined, 'item-4')
  })

  it('lets a user set a new WIP limit from the column header', async () => {
    const setColumnWipLimit = vi.fn()
    const ws = await createMockWorkspace([makeWorkItem('1', 'ready')], { setColumnWipLimit })
    render(<BoardView ws={ws} />)

    fireEvent.click(screen.getByRole('button', { name: /1.*click to edit WIP limit/ }))
    const input = screen.getByLabelText('WIP limit for Ready')
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.submit(input.closest('form')!)

    expect(setColumnWipLimit).toHaveBeenCalledWith('ready', 5)
  })

  it('lets a user clear an existing WIP limit', async () => {
    const setColumnWipLimit = vi.fn()
    const ws = await createMockWorkspace([makeWorkItem('1', 'ready')], {
      wipLimits: { ready: 4 },
      setColumnWipLimit
    })
    render(<BoardView ws={ws} />)

    fireEvent.click(screen.getByRole('button', { name: /1 of 4/ }))
    const input = screen.getByLabelText('WIP limit for Ready')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.submit(input.closest('form')!)

    expect(setColumnWipLimit).toHaveBeenCalledWith('ready', null)
  })

  it('marks the drop target and draws a line where the dragged card will land', async () => {
    const items = [
      makeWorkItem('a', 'ready'),
      makeWorkItem('b', 'ready'),
      makeWorkItem('c', 'backlog')
    ]
    const ws = await createMockWorkspace(items, {
      draggingWorkItemId: 'c',
      dragOverStatus: 'ready',
      dragOverLaneId: null
    })
    render(<BoardView ws={ws} />)

    const ready = column('ready')
    expect(ready.className).toContain('is-drop-target')
    // Manual order is most recently updated first, so a moved card lands on top.
    const line = ready.querySelector('.board-column__drop-line')!
    expect(line).toBeTruthy()
    expect(line.nextElementSibling?.getAttribute('aria-label')).toBe('Item a')
    expect(column('backlog').querySelector('.board-column__drop-line')).toBeNull()
  })
})

describe('BoardView toolbar', () => {
  it('saves filters, clears them, and reapplies the saved preset to reproduce the result set', async () => {
    const items = [
      { ...makeWorkItem('release', 'ready'), title: 'Release review', priority: 'high' as const },
      { ...makeWorkItem('other', 'ready'), title: 'Other task', priority: 'low' as const }
    ]
    const base = await createMockWorkspace(items)
    const PresetHarness = () => {
      const [query, setQuery] = useState('release')
      const [priority, setPriority] = useState<PlanningPriority | 'all'>('high')
      const [presets, setPresets] = useState<PlanningBoardPreset[]>([])
      const [selectedPresetId, setSelectedPresetId] = useState('')
      const filtered = items.filter(
        (item) =>
          (!query || item.title.toLowerCase().includes(query)) &&
          (priority === 'all' || item.priority === priority)
      )
      const saveBoardPreset = async (name: string) => {
        const preset: PlanningBoardPreset = {
          id: 'release-review',
          projectId: 'proj-1',
          name,
          criteria: { query, priority, milestoneId: 'all' },
          createdAt: 1,
          updatedAt: 1
        }
        setPresets([preset])
        setSelectedPresetId(preset.id)
      }
      const applyBoardPreset = (presetId: string) => {
        setSelectedPresetId(presetId)
        const preset = presets.find((candidate) => candidate.id === presetId)
        if (preset) {
          setQuery(preset.criteria.query)
          setPriority(preset.criteria.priority)
        }
      }
      const ws = withWorkspace(base, {
        filteredWorkItems: filtered,
        itemsByStatus: new Map(
          COLUMNS.map((column) => [
            column.status,
            filtered.filter((item) => item.status === column.status)
          ])
        ),
        boardQuery: query,
        setBoardQuery: setQuery,
        boardPriority: priority,
        setBoardPriority: setPriority,
        boardPresets: presets,
        selectedBoardPresetId: selectedPresetId,
        saveBoardPreset,
        applyBoardPreset,
        boardFiltersActive: query !== '' || priority !== 'all',
        clearBoardFilters: () => {
          setQuery('')
          setPriority('all')
        }
      })
      return <BoardView ws={ws} />
    }

    render(withFeatures(<PresetHarness />))

    expect(screen.getByText('1 of 2 tasks')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save…' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save current filters…' }))
    // Named in a small dialog: Electron has no window.prompt().
    const dialog = screen.getByRole('dialog', { name: 'Save current filters' })
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Release review' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('2 of 2 tasks')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Saved filters'), {
      target: { value: 'release-review' }
    })
    expect(screen.getByText('1 of 2 tasks')).toBeInTheDocument()
  })

  it('keeps grouping, sorting and Hide done under View options', async () => {
    const setBoardGroupBy = vi.fn()
    const setBoardHideDone = vi.fn()
    const ws = await createMockWorkspace([], { setBoardGroupBy, setBoardHideDone })
    render(withFeatures(<BoardView ws={ws} />))

    expect(screen.queryByLabelText('Group by')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'View options' }))
    const options = screen.getByRole('dialog', { name: 'View options' })
    fireEvent.change(within(options).getByLabelText('Group by'), { target: { value: 'goal' } })
    fireEvent.click(within(options).getByLabelText('Hide done'))
    expect(setBoardGroupBy).toHaveBeenCalledWith('goal')
    expect(setBoardHideDone).toHaveBeenCalledWith(true)
  })

  it('replaces the toolbar with the bulk bar while tasks are selected', async () => {
    const bulkUpdateWorkItems = vi.fn(async () => {})
    const deleteWorkItems = vi.fn(async () => {})
    const ws = await createMockWorkspace(
      [makeWorkItem('1', 'ready'), makeWorkItem('2', 'backlog')],
      {
        bulkUpdateWorkItems,
        deleteWorkItems
      }
    )
    render(withFeatures(<BoardView ws={ws} />))

    expect(screen.getByRole('toolbar', { name: 'Board filters' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 1' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 2' }))

    expect(screen.queryByRole('toolbar', { name: 'Board filters' })).toBeNull()
    const bar = within(screen.getByRole('toolbar', { name: 'Bulk actions' }))
    expect(bar.getByText('2 selected')).toBeTruthy()

    fireEvent.change(bar.getByLabelText('Set priority'), { target: { value: 'high' } })
    expect(bulkUpdateWorkItems).toHaveBeenCalledWith(['1', '2'], { priority: 'high' })
  })

  it('moves the selection to the recycle bin, through the action that offers undo', async () => {
    const deleteWorkItems = vi.fn(async () => {})
    const ws = await createMockWorkspace([makeWorkItem('1', 'ready')], { deleteWorkItems })
    render(withFeatures(<BoardView ws={ws} />))

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move to recycle bin' }))
    expect(deleteWorkItems).toHaveBeenCalledWith([expect.objectContaining({ id: '1' })])
  })

  it('offers bulk queueing only while agents are on', async () => {
    const ws = await createMockWorkspace([makeWorkItem('1', 'ready')])
    const { unmount } = render(withFeatures(<BoardView ws={ws} />))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 1' }))
    expect(screen.queryByRole('button', { name: /for agent/ })).toBeNull()
    unmount()

    render(withFeatures(<BoardView ws={ws} />, true))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 1' }))
    expect(screen.getByRole('button', { name: 'Queue 1 for agent' })).toBeTruthy()
  })

  it('selects a whole column from its header', async () => {
    const ws = await createMockWorkspace([makeWorkItem('1', 'ready'), makeWorkItem('2', 'ready')])
    render(withFeatures(<BoardView ws={ws} />))
    fireEvent.click(screen.getByRole('button', { name: 'Select all in Ready' }))
    expect(screen.getByText('2 selected')).toBeTruthy()
  })
})
