// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkItemDrawer } from '@renderer/views/planning/WorkItemDrawer'
import { TaskChecklistEditor } from '@renderer/views/planning/TaskChecklistEditor'
import type { PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { ConfirmProvider } from '@renderer/ui'
import type { PlanningWorkItem } from '@shared/nexus-api'
import { makeWorkItem } from '../../fixtures/planning-records'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

let base: PlanningWorkspace

beforeEach(async () => {
  base = await renderPlanningWorkspace()
})

const shell = (ui: ReactElement, agents = false) => (
  <MemoryRouter>
    <ConfirmProvider>
      <StaticFeaturesProvider value={{ agents, ai: false }}>{ui}</StaticFeaturesProvider>
    </ConfirmProvider>
  </MemoryRouter>
)

function drawerWorkspace(
  item: PlanningWorkItem,
  workItems: PlanningWorkItem[],
  overrides: Partial<PlanningWorkspace> = {}
): PlanningWorkspace {
  return withWorkspace(base, {
    selectedWorkItem: item,
    selectedWorkItemId: item.id,
    workItems,
    workItemsById: new Map(workItems.map((candidate) => [candidate.id, candidate])),
    editTitle: item.title,
    editStatus: item.status,
    editDependencyIds: item.dependencyIds,
    ...overrides
  })
}

describe('Checklist row editor', () => {
  function Harness({
    initial,
    onChange
  }: {
    initial: string[]
    onChange?: (items: string[]) => void
  }) {
    const [items, setItems] = useState(initial)
    return (
      <TaskChecklistEditor
        items={items}
        onChange={(next) => {
          setItems(next)
          onChange?.(next)
        }}
      />
    )
  }
  const rows = () =>
    screen.getAllByRole('textbox').map((input) => (input as HTMLInputElement).value)

  it('adds a row with the button and after a row with Enter', () => {
    render(<Harness initial={['First']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }))
    expect(rows()).toEqual(['First', ''])
    expect(document.activeElement).toBe(screen.getByLabelText('Checklist item 2'))

    fireEvent.change(screen.getByLabelText('Checklist item 2'), { target: { value: 'Third' } })
    fireEvent.keyDown(screen.getByLabelText('Checklist item 1'), { key: 'Enter' })
    expect(rows()).toEqual(['First', '', 'Third'])
  })

  it('reorders rows', () => {
    render(<Harness initial={['One', 'Two', 'Three']} />)
    expect(screen.getByRole('button', { name: 'Move item 1 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move item 3 down' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Move item 3 up' }))
    expect(rows()).toEqual(['One', 'Three', 'Two'])
    fireEvent.click(screen.getByRole('button', { name: 'Move item 1 down' }))
    expect(rows()).toEqual(['Three', 'One', 'Two'])
  })

  it('deletes a row', () => {
    const onChange = vi.fn()
    render(<Harness initial={['One', 'Two']} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete item 1' }))
    expect(rows()).toEqual(['Two'])
    expect(onChange).toHaveBeenLastCalledWith(['Two'])
  })
})

describe('Task drawer', () => {
  it('offers dependencies other than the task itself and its subtasks', async () => {
    const parent = makeWorkItem('parent', { title: 'Parent task' })
    const items = [
      parent,
      makeWorkItem('child', {
        title: 'Its subtask',
        parentWorkItemId: 'parent',
        subtaskPhaseNumber: 1
      }),
      makeWorkItem('other', { title: 'Another task' })
    ]
    render(shell(<WorkItemDrawer ws={drawerWorkspace(parent, items)} />))

    const picker = screen.getByRole('combobox', { name: 'Add a dependency' })
    fireEvent.click(picker)
    const options = screen.getAllByRole('option').map((option) => option.textContent)
    expect(options.some((text) => text?.includes('Another task'))).toBe(true)
    expect(options.some((text) => text?.includes('Parent task'))).toBe(false)
    expect(options.some((text) => text?.includes('Its subtask'))).toBe(false)
  })

  it('lists chosen dependencies with their status and lets them be removed', () => {
    const item = makeWorkItem('a', { title: 'Task A', dependencyIds: ['b'] })
    const items = [item, makeWorkItem('b', { title: 'Task B', status: 'done' })]
    const setEditDependencyIds = vi.fn()
    render(
      shell(
        <WorkItemDrawer
          ws={drawerWorkspace(item, items, {
            projectedStatus: (i) => i.status,
            setEditDependencyIds
          })}
        />
      )
    )
    const list = within(screen.getByRole('list', { name: 'Waits on' }))
    expect(list.getByRole('img', { name: 'Done' })).toBeTruthy()
    fireEvent.click(list.getByRole('button', { name: 'Remove Task B from dependencies' }))
    expect(setEditDependencyIds).toHaveBeenCalled()
  })

  it('asks through the confirm dialog before closing with unsaved edits', async () => {
    const item = makeWorkItem('a', { title: 'Task A' })
    const closeWorkItem = vi.fn()
    render(
      shell(<WorkItemDrawer ws={drawerWorkspace(item, [item], { isDirty: true, closeWorkItem })} />)
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Discard your changes?' })
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(closeWorkItem).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const again = await screen.findByRole('alertdialog', { name: 'Discard your changes?' })
    await act(async () => {
      fireEvent.click(within(again).getByRole('button', { name: 'Discard changes' }))
    })
    await waitFor(() => expect(closeWorkItem).toHaveBeenCalledTimes(1))
  })

  it('closes at once when nothing was changed', () => {
    const item = makeWorkItem('a', { title: 'Task A' })
    const closeWorkItem = vi.fn()
    render(
      shell(
        <WorkItemDrawer ws={drawerWorkspace(item, [item], { isDirty: false, closeWorkItem })} />
      )
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    return waitFor(() => expect(closeWorkItem).toHaveBeenCalled())
  })

  it('shows no agent section or control while agents are off', () => {
    const item = makeWorkItem('a', { title: 'Task A' })
    const { unmount } = render(shell(<WorkItemDrawer ws={drawerWorkspace(item, [item])} />))
    for (const name of ['Agent run', 'Verification', 'For the agent']) {
      expect(screen.queryByRole('heading', { name })).toBeNull()
    }
    expect(screen.queryByLabelText('Auto-continue')).toBeNull()
    unmount()

    render(shell(<WorkItemDrawer ws={drawerWorkspace(item, [item])} />, true))
    expect(screen.getByRole('heading', { name: 'Agent run' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Verification' })).toBeTruthy()
  })
})
