// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { BoardView } from '@renderer/views/planning/BoardView'
import { COLUMNS, type PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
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

describe('BoardView WIP limits', () => {
  const createMockWorkspace = (
    items: PlanningWorkItem[],
    overrides: Partial<PlanningWorkspace> = {}
  ): PlanningWorkspace => {
    const itemsByStatus = new Map(
      COLUMNS.map((column) => [
        column.status,
        items.filter((item) => item.status === column.status)
      ])
    )
    return {
      // BoardView reads these for its goal swimlanes; without them the
      // component throws before rendering a single column.
      goals: [],
      goalIdForItem: () => null,
      queuePositionOf: () => -1,
      sessionForWorkItem: () => null,
      setTranscriptSessionId: vi.fn(),
      canStartAgent: () => false,
      unmetDependencies: () => [],
      openBlockersByWorkItem: new Map(),
      goalNames: new Map(),
      milestones: [],
      workItems: items,
      filteredWorkItems: items,
      itemsByStatus,
      lastStatusChangeAt: new Map(),
      loading: false,
      busy: false,
      isBusyOn: () => false,
      handoffCopiedId: null,
      boardQuery: '',
      setBoardQuery: vi.fn(),
      boardPriority: 'all',
      setBoardPriority: vi.fn(),
      boardMilestoneId: 'all',
      setBoardMilestoneId: vi.fn(),
      boardPresets: [],
      selectedBoardPresetId: '',
      applyBoardPreset: vi.fn(),
      saveBoardPreset: vi.fn(),
      renameBoardPreset: vi.fn(),
      deleteBoardPreset: vi.fn(),
      boardGroupBy: 'none',
      setBoardGroupBy: vi.fn(),
      boardFiltersActive: false,
      clearBoardFilters: vi.fn(),
      dragOverStatus: null,
      dragOverLaneId: null,
      setDragOverStatus: vi.fn(),
      setDragOverLaneId: vi.fn(),
      draggingWorkItemId: null,
      setDraggingWorkItemId: vi.fn(),
      dropWorkItem: vi.fn(),
      openWorkItemCreate: vi.fn(),
      projectedStatus: (item: PlanningWorkItem) => item.status,
      milestoneNames: new Map(),
      executionLabel: () => null,
      dependenciesComplete: () => true,
      moveWorkItem: vi.fn(),
      improveSpecificWorkItem: vi.fn(),
      deleteWorkItem: vi.fn(),
      openWorkItem: vi.fn(),
      queueWorkItem: vi.fn(),
      setWorkItemMenu: vi.fn(),
      pendingMilestoneMove: null,
      cancelMilestoneMove: vi.fn(),
      confirmMilestoneMove: vi.fn(),
      wipLimits: {},
      setColumnWipLimit: vi.fn(),
      ...overrides
    } as unknown as PlanningWorkspace
  }

  it('shows a plain count when no WIP limit is set', () => {
    const ws = createMockWorkspace([makeWorkItem('1', 'active'), makeWorkItem('2', 'active')])
    render(<BoardView ws={ws} />)

    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('displays count/limit and does not warn when under the limit', () => {
    const ws = createMockWorkspace([makeWorkItem('1', 'active')], { wipLimits: { active: 3 } })
    render(<BoardView ws={ws} />)

    const control = screen.getByRole('button', { name: /1 of 3/ })
    expect(control).toHaveTextContent('1/3')
    expect(control.className).not.toContain('nexus-planning-column-count--over')
  })

  it('shows a non-blocking warning when the column exceeds its WIP limit, without preventing drop', () => {
    const items = [
      makeWorkItem('1', 'active'),
      makeWorkItem('2', 'active'),
      makeWorkItem('3', 'active')
    ]
    const dropWorkItem = vi.fn()
    const ws = createMockWorkspace(items, { wipLimits: { active: 2 }, dropWorkItem })
    render(<BoardView ws={ws} />)

    const control = screen.getByRole('button', { name: /3 of 2/ })
    expect(control).toHaveTextContent('3/2')
    expect(control.className).toContain('nexus-planning-column-count--over')

    // Dragging another item onto the already-over-limit column is still allowed (advisory only).
    const activeColumn = document.querySelector('.nexus-planning-column--active') as HTMLElement
    const dataTransfer = {
      getData: () => 'item-4',
      setData: vi.fn(),
      dropEffect: ''
    }
    fireEvent.drop(activeColumn, { dataTransfer })

    expect(dropWorkItem).toHaveBeenCalledWith('active', undefined, 'item-4')
  })

  it('lets a user set a new WIP limit from the column header', () => {
    const setColumnWipLimit = vi.fn()
    const ws = createMockWorkspace([makeWorkItem('1', 'ready')], { setColumnWipLimit })
    render(<BoardView ws={ws} />)

    fireEvent.click(screen.getByRole('button', { name: /1.*click to edit WIP limit/ }))
    const input = screen.getByLabelText('Set WIP limit for ready')
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.submit(input.closest('form')!)

    expect(setColumnWipLimit).toHaveBeenCalledWith('ready', 5)
  })

  it('lets a user clear an existing WIP limit', () => {
    const setColumnWipLimit = vi.fn()
    const ws = createMockWorkspace([makeWorkItem('1', 'ready')], {
      wipLimits: { ready: 4 },
      setColumnWipLimit
    })
    render(<BoardView ws={ws} />)

    fireEvent.click(screen.getByRole('button', { name: /1 of 4/ }))
    const input = screen.getByLabelText('Set WIP limit for ready')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.submit(input.closest('form')!)

    expect(setColumnWipLimit).toHaveBeenCalledWith('ready', null)
  })

  it('saves filters, clears them, and reapplies the saved preset to reproduce the result set', () => {
    const items = [
      { ...makeWorkItem('release', 'ready'), title: 'Release review', priority: 'high' as const },
      { ...makeWorkItem('other', 'ready'), title: 'Other task', priority: 'low' as const }
    ]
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
      const ws = createMockWorkspace(items, {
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

    vi.spyOn(window, 'prompt').mockReturnValue('Release review')
    render(<PresetHarness />)

    expect(screen.getByText('1 of 2 items')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save current filters as...' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('2 of 2 items')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Saved filter presets'), {
      target: { value: 'release-review' }
    })
    expect(screen.getByText('1 of 2 items')).toBeInTheDocument()
  })
})
