// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import type { InterfaceLevel } from '@shared/interface-level'
import type { NexusAPI, PlanningWorkItem, RendererProject } from '@shared/nexus-api'
import { NexusProvider } from '@renderer/context/NexusContext'
import { WorkItemDrawer } from '@renderer/views/planning/WorkItemDrawer'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import { useMoreAtNextLevel } from '@renderer/components/InterfaceLevelSwitch'
import { ConfirmProvider, ToastProvider } from '@renderer/ui'
import { __resetDismissableStackForTests } from '@renderer/hooks/useDismissable'
import { makeWorkItem } from '../../fixtures/planning-records'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'

/** How much to show in the task drawer: fields left out, never a field that holds a value. */

const project = { id: 'p1', name: 'Shop', enabled: true } as RendererProject

const api: Partial<NexusAPI> = {
  getProjects: async () => ({ ok: true, value: [project] }),
  getAreas: async () => ({ ok: true, value: [] })
}

function shell(ui: ReactElement, level: InterfaceLevel, onChange = vi.fn()) {
  return (
    <MemoryRouter>
      <NexusProvider>
        <ToastProvider>
          <ConfirmProvider>
            <StaticFeaturesProvider value={{ agents: false, ai: false }}>
              <StaticInterfaceLevelProvider level={level} onChange={onChange}>
                {ui}
              </StaticInterfaceLevelProvider>
            </StaticFeaturesProvider>
          </ConfirmProvider>
        </ToastProvider>
      </NexusProvider>
    </MemoryRouter>
  )
}

async function openDrawer(
  level: InterfaceLevel,
  overrides: Partial<PlanningWorkItem> = {},
  edits: Record<string, unknown> = {},
  onChange = vi.fn()
) {
  const base = await renderPlanningWorkspace({ api })
  const task = makeWorkItem('a', { projectId: 'p1', title: 'Fix the login', ...overrides })
  const ws = withWorkspace(base, {
    selectedWorkItem: task,
    selectedWorkItemId: task.id,
    workItems: [task],
    workItemsById: new Map([[task.id, task]]),
    editTitle: task.title,
    editStatus: task.status,
    editDependencyIds: [],
    ...edits
  })
  render(shell(<WorkItemDrawer ws={ws} />, level, onChange))
  await screen.findByRole('combobox', { name: 'Priority' })
  return onChange
}

afterEach(() => __resetDismissableStackForTests())

describe('the task drawer at each level', () => {
  it('keeps to the everyday fields at Essentials, and says how to see more', async () => {
    const onChange = await openDrawer('essentials')
    expect(screen.getByRole('combobox', { name: 'Priority' })).toBeVisible()
    expect(screen.queryByLabelText('Start date')).toBeNull()
    expect(screen.queryByLabelText('Show from')).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Milestone' })).toBeNull()
    expect(screen.queryByLabelText('Estimate')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Dependencies' })).toBeNull()

    expect(screen.getByText(/Some fields are hidden at Essentials/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Show Standard' }))
    expect(onChange).toHaveBeenCalledWith('standard')
  })

  it('always shows a field that holds a value, at any level', async () => {
    await openDrawer(
      'essentials',
      { startDate: '2026-11-02', dependencyIds: ['b'] },
      { editStartDate: '2026-11-02', editDependencyIds: ['b'] }
    )
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-11-02')
    expect(screen.getByRole('heading', { name: 'Dependencies' })).toBeVisible()
  })

  it('shows the planning fields at Standard', async () => {
    await openDrawer('standard')
    expect(screen.getByLabelText('Start date')).toBeVisible()
    expect(screen.getByLabelText('Show from')).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Milestone' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Dependencies' })).toBeVisible()
  })

  it('shows every field, with no note, at Everything', async () => {
    await openDrawer('everything')
    expect(screen.getByLabelText('Start date')).toBeVisible()
    expect(screen.queryByText(/Some fields are hidden/)).toBeNull()
  })

  it('leaves the rarer task actions out of the menu below Everything', async () => {
    await openDrawer('essentials')
    fireEvent.click(screen.getByRole('button', { name: 'Task actions' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /Copy task/ })).toBeVisible()
    expect(within(menu).queryByRole('menuitem', { name: /Save as task template/ })).toBeNull()
    expect(within(menu).queryByRole('menuitem', { name: /Mark as duplicate/ })).toBeNull()
  })

  it('keeps every task action at Everything', async () => {
    await openDrawer('everything')
    fireEvent.click(screen.getByRole('button', { name: 'Task actions' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /Save as task template/ })).toBeVisible()
    expect(within(menu).getByRole('menuitem', { name: /Mark as duplicate/ })).toBeVisible()
  })
})

describe('"More in …" at the end of a shortened menu', () => {
  const wrapper =
    (level: InterfaceLevel, onChange = vi.fn()) =>
    ({ children }: { children: ReactNode }) => (
      <StaticInterfaceLevelProvider level={level} onChange={onChange}>
        {children}
      </StaticInterfaceLevelProvider>
    )

  it('offers the next level up, and nothing at Everything', () => {
    const onChange = vi.fn()
    const { result } = renderHook(() => useMoreAtNextLevel(), {
      wrapper: wrapper('essentials', onChange)
    })
    expect(result.current?.label).toBe('More in Standard…')
    act(() => result.current?.onSelect?.())
    expect(onChange).toHaveBeenCalledWith('standard')

    const top = renderHook(() => useMoreAtNextLevel(), { wrapper: wrapper('everything') })
    expect(top.result.current).toBeNull()
  })
})
