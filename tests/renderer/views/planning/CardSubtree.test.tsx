// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanningCard } from '@renderer/views/planning/PlanningCard'
import { childrenOf } from '@renderer/views/planning/CardSubtree'
import type { PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import { useExpandedCards } from '@renderer/hooks/useExpandedCards'
import { subtasksByParent } from '@shared/planning/dependencies'
import type { PlanningWorkItem } from '@shared/ostler-api'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'

function workItem(overrides: Partial<PlanningWorkItem> = {}): PlanningWorkItem {
  return {
    id: 'wi-1',
    projectId: 'p1',
    title: 'Launch the site',
    description: '',
    status: 'ready',
    priority: 'medium',
    labels: [],
    acceptanceCriteria: [],
    checkedCriteria: [],
    dependencyIds: [],
    milestoneId: null,
    targetDate: null,
    startDate: null,
    assigneeId: null,
    estimate: null,
    autoQueue: false,
    linkedHarnessTaskId: null,
    parentWorkItemId: null,
    createdAt: 1,
    ...overrides
  } as unknown as PlanningWorkItem
}

const parent = workItem({
  acceptanceCriteria: ['Copy reviewed', 'Domain bought'],
  checkedCriteria: ['Copy reviewed']
})
const childA = workItem({
  id: 'wi-2',
  title: 'Write the pages',
  parentWorkItemId: 'wi-1',
  orderKey: 'b'
})
const childB = workItem({
  id: 'wi-3',
  title: 'Pick a host',
  parentWorkItemId: 'wi-1',
  orderKey: 'a',
  status: 'done'
})
const grandchild = workItem({ id: 'wi-4', title: 'Compare prices', parentWorkItemId: 'wi-3' })
const items = [parent, childA, childB, grandchild]

let ws: PlanningWorkspace
beforeEach(async () => {
  localStorage.clear()
  ws = withWorkspace(await renderPlanningWorkspace(), {
    workItems: items,
    workItemsById: new Map(items.map((item) => [item.id, item])),
    subtasksByParent: subtasksByParent(items),
    openWorkItem: vi.fn()
  })
})

/** The card as the Board shows it, with the Board's unfolded cards. */
function Card({ item = parent }: { item?: PlanningWorkItem }) {
  const expansion = useExpandedCards('p1')
  return (
    <PlanningCard
      item={item}
      ws={ws}
      subtaskCount={ws.subtasksByParent.get(item.id)?.length ?? 0}
      expansion={expansion}
    />
  )
}

const cardOf = (title: string) => screen.getByRole('article', { name: new RegExp(title) })

describe('Board card tree', () => {
  it('puts open subtasks first and finished ones last, each by phase and their own order', () => {
    const open = workItem({
      id: 'wi-5',
      title: 'Order a sign',
      parentWorkItemId: 'wi-1',
      orderKey: 'a'
    })
    const all = [...items, open]
    const withOpen = withWorkspace(ws, {
      workItems: all,
      workItemsById: new Map(all.map((item) => [item.id, item])),
      subtasksByParent: subtasksByParent(all)
    })
    // wi-3 is done: last, though its own order comes first.
    expect(childrenOf(withOpen, 'wi-1').map((item) => item.id)).toEqual(['wi-5', 'wi-2', 'wi-3'])
  })

  it('unfolds the checklist and a full card per subtask, and folds them away', () => {
    render(<Card />)
    expect(screen.queryByRole('group')).toBeNull()
    const toggle = screen.getByRole('button', { name: /Show checklist and subtasks of Launch/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)

    const tree = screen.getByRole('group', { name: /of Launch the site/ })
    expect(within(tree).getByText('Copy reviewed').closest('li')?.className).toContain('is-done')
    expect(within(tree).getByText('Domain bought')).toBeTruthy()
    const cards = within(tree).getAllByRole('article')
    expect(cards.map((card) => card.getAttribute('data-work-item-id'))).toEqual(['wi-2', 'wi-3'])
    expect(cards[1].className).toContain('is-nested')
    expect(cards[1].getAttribute('data-status')).toBe('done')
    // Out of the columns, a subtask's card says its status.
    expect(within(cardOf('Pick a host')).getByText('Done')).toBeTruthy()
    expect(ws.openWorkItem).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Hide checklist and subtasks of Launch/ }))
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('unfolds a subtask in turn, and opens a subtask without opening its parent', () => {
    render(<Card />)
    fireEvent.click(screen.getByRole('button', { name: /Show checklist and subtasks of Launch/ }))
    expect(screen.queryByText('Compare prices')).toBeNull()
    // Only a subtask with something under it has a chevron.
    expect(
      screen.queryByRole('button', { name: /Show checklist and subtasks of Write/ })
    ).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: /Show checklist and subtasks of Pick a host/ })
    )
    fireEvent.click(screen.getByText('Compare prices'))
    expect(ws.openWorkItem).toHaveBeenCalledTimes(1)
    expect(ws.openWorkItem).toHaveBeenCalledWith(grandchild)
  })

  it('remembers which cards are unfolded', () => {
    const { unmount } = render(<Card />)
    fireEvent.click(screen.getByRole('button', { name: /Show checklist and subtasks of Launch/ }))
    unmount()
    render(<Card />)
    expect(screen.getByRole('group', { name: /of Launch the site/ })).toBeTruthy()
  })

  it('has no chevron when there is nothing to unfold', () => {
    render(<Card item={childA} />)
    expect(screen.queryByRole('button', { name: /Show checklist/ })).toBeNull()
  })
})
