// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BoardView } from '@renderer/views/planning/BoardView'
import { COLUMNS, type PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import type { PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'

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
      milestones: [],
      workItems: items,
      filteredWorkItems: items,
      itemsByStatus,
      loading: false,
      busy: false,
      boardQuery: '',
      setBoardQuery: vi.fn(),
      boardPriority: 'all',
      setBoardPriority: vi.fn(),
      boardMilestoneId: 'all',
      setBoardMilestoneId: vi.fn(),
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
})
