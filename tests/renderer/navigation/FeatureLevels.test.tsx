// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { isShownAt, type InterfaceLevel, type LevelledFeature } from '@shared/interface-level'
import type {
  NexusAPI,
  PlanningFieldDefinition,
  PlanningWorkItem,
  RendererProject
} from '@shared/nexus-api'
import { LIST_COLUMN_LEVELS, listGroupByOptions } from '@shared/planning/list'
import { NexusProvider } from '@renderer/context/NexusContext'
import { PlanningCard } from '@renderer/views/planning/PlanningCard'
import { WorkItemDrawer } from '@renderer/views/planning/WorkItemDrawer'
import { StatusUpdateChip } from '@renderer/components/status-updates/StatusUpdateChip'
import { ExportProjectDialog } from '@renderer/components/ExportProjectDialog'
import { ProjectSettingsDialog } from '@renderer/components/ProjectSettingsDialog'
import { FillDayButton } from '@renderer/components/time-blocks/BlockMoves'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import { ConfirmProvider, ToastProvider } from '@renderer/ui'
import { __resetDismissableStackForTests } from '@renderer/hooks/useDismissable'
import { makeWorkItem } from '../fixtures/planning-records'
import { renderPlanningWorkspace, withWorkspace } from '../fixtures/planning-workspace'
import { installNexusApi } from '../fixtures/nexus-api'

/**
 * How much to show, at each place the finish pass levelled: hidden below its
 * level, shown at its level, and shown at every level while it is in use.
 */

const project = { id: 'p1', name: 'Shop', enabled: true, taskPrefix: 'SHOP' } as RendererProject

const baseApi: Partial<NexusAPI> = {
  getProjects: async () => ({ ok: true, value: [project] }),
  getAreas: async () => ({ ok: true, value: [] })
}

function shell(ui: ReactElement, level: InterfaceLevel) {
  return (
    <MemoryRouter>
      <NexusProvider>
        <ToastProvider>
          <ConfirmProvider>
            <StaticFeaturesProvider value={{ agents: false, ai: false }}>
              <StaticInterfaceLevelProvider level={level}>{ui}</StaticInterfaceLevelProvider>
            </StaticFeaturesProvider>
          </ConfirmProvider>
        </ToastProvider>
      </NexusProvider>
    </MemoryRouter>
  )
}

const task = (overrides: Partial<PlanningWorkItem> = {}) =>
  makeWorkItem('a', { projectId: 'p1', title: 'Fix the login', number: 12, ...overrides })

afterEach(() => __resetDismissableStackForTests())

describe("a task card's menu at each level", () => {
  async function openCardMenu(level: InterfaceLevel, overrides: Partial<PlanningWorkItem> = {}) {
    const ws = await renderPlanningWorkspace({ api: baseApi })
    render(shell(<PlanningCard item={task(overrides)} ws={ws} />, level))
    await screen.findByText('SHOP-12')
    fireEvent.click(screen.getByRole('button', { name: /More actions/ }))
    return screen.getByRole('menu')
  }

  it('keeps to the everyday at Essentials, and ends with More in Standard…', async () => {
    const menu = await openCardMenu('essentials')
    expect(within(menu).getByRole('menuitem', { name: /Copy ID/ })).toBeVisible()
    for (const name of [/Start timer/, /Focus…/, /Block time/, /Pin to desktop/, /branch name/])
      expect(within(menu).queryByRole('menuitem', { name }), String(name)).toBeNull()
    expect(within(menu).queryByRole('group', { name: 'Milestone' })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: /More in Standard…/ })).toBeVisible()
  })

  it('adds time, Focus, time blocks and Pin to desktop at Standard', async () => {
    const menu = await openCardMenu('standard')
    for (const name of [/Start timer/, /Focus…/, /Block time/, /Pin to desktop/])
      expect(within(menu).getByRole('menuitem', { name }), String(name)).toBeVisible()
    expect(within(menu).queryByRole('menuitem', { name: /branch name/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: /More in Everything…/ })).toBeVisible()
  })

  it('offers Copy branch name at Everything, with nothing more to show', async () => {
    const menu = await openCardMenu('everything')
    expect(within(menu).getByRole('menuitem', { name: /Copy branch name/ })).toBeVisible()
    expect(within(menu).queryByRole('menuitem', { name: /More in/ })).toBeNull()
  })

  it("keeps a task's milestone in its menu at Essentials while it has one", async () => {
    const menu = await openCardMenu('essentials', { milestoneId: 'm1' })
    expect(within(menu).getByRole('group', { name: 'Milestone' })).toBeVisible()
  })
})

describe('the task drawer at each level', () => {
  const types = [{ id: 'bug', projectId: 'p1', name: 'Bug', icon: 'bug', order: 0 }] as never
  const versions = [
    {
      id: 1,
      projectId: 'p1',
      workItemId: 'a',
      text: 'An older description',
      actor: { kind: 'human' },
      startedAt: 1_760_000_000_000,
      endedAt: 1_760_000_060_000
    }
  ] as never

  async function openDrawer(
    level: InterfaceLevel,
    overrides: Partial<PlanningWorkItem> = {},
    edits: Record<string, unknown> = {}
  ) {
    const api: Partial<NexusAPI> = {
      ...baseApi,
      getPlanningDescriptionVersions: async () => ({ ok: true, value: versions })
    }
    const base = await renderPlanningWorkspace({ api })
    const item = task({ acceptanceCriteria: ['Buy milk'], ...overrides })
    const ws = withWorkspace(base, {
      selectedWorkItem: item,
      selectedWorkItemId: item.id,
      workItems: [item],
      workItemsById: new Map([[item.id, item]]),
      editTitle: item.title,
      editStatus: item.status,
      editCriteria: item.acceptanceCriteria,
      editDependencyIds: [],
      taskTypes: types,
      ...edits
    })
    render(shell(<WorkItemDrawer ws={ws} />, level))
    await screen.findByRole('combobox', { name: 'Priority' })
  }

  it('leaves out Type, History and checklist dates at Essentials', async () => {
    await openDrawer('essentials')
    expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Date and person for Buy milk/ })).toBeNull()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'History' })).toBeNull())
  })

  it('shows them at Standard', async () => {
    await openDrawer('standard')
    expect(screen.getByRole('combobox', { name: 'Type' })).toBeVisible()
    expect(screen.getByRole('button', { name: /Date and person for Buy milk/ })).toBeVisible()
    expect(await screen.findByRole('button', { name: 'History' })).toBeVisible()
  })

  it("shows a task's type and an item's date at Essentials when they are set", async () => {
    await openDrawer(
      'essentials',
      {
        typeId: 'bug',
        checklistDetails: [{ text: 'Buy milk', dueDate: '2026-11-02', assigneeId: null }]
      },
      { editTypeId: 'bug' }
    )
    expect(screen.getByRole('combobox', { name: 'Type' })).toBeVisible()
    expect(screen.getByRole('button', { name: /Date and person for Buy milk/ })).toBeVisible()
  })

  it("ends the task's menu with More in Standard… below Everything", async () => {
    await openDrawer('essentials')
    fireEvent.click(screen.getByRole('button', { name: 'Task actions' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).queryByRole('menuitem', { name: /Pin to desktop/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: /More in Standard…/ })).toBeVisible()
  })
})

describe("the Board's and the List's groupings", () => {
  const rule = (level: InterfaceLevel) => (feature: LevelledFeature, inUse?: boolean) =>
    isShownAt(level, feature, inUse)
  const values = (level: InterfaceLevel, current: Parameters<typeof listGroupByOptions>[1]) =>
    listGroupByOptions([] as PlanningFieldDefinition[], { ...current, shown: rule(level) }).map(
      (option) => option.value
    )

  it('offers grouping by milestone and type from Standard, or while the List uses it', () => {
    expect(values('essentials', { hasTypes: true })).not.toContain('milestone')
    expect(values('essentials', { hasTypes: true })).not.toContain('type')
    expect(values('standard', { hasTypes: true })).toEqual(
      expect.arrayContaining(['milestone', 'type'])
    )
    expect(values('essentials', { hasTypes: true, current: 'milestone' })).toContain('milestone')
  })

  it("levels the List's start, estimate and milestone columns as the drawer's fields", () => {
    expect(LIST_COLUMN_LEVELS).toEqual({
      start: 'task:start-date',
      estimate: 'task:estimate',
      milestone: 'task:milestone'
    })
  })
})

describe("Home's status chip", () => {
  const latest = { health: 'on-track', postedAt: Date.now() } as never

  it('says nothing about status updates at Essentials for a project without any', () => {
    render(
      <StaticInterfaceLevelProvider level="essentials">
        <StatusUpdateChip latest={null} reminder={undefined} />
      </StaticInterfaceLevelProvider>
    )
    expect(screen.queryByText('No update yet')).toBeNull()
  })

  it("shows a project's update at any level, and No update yet at Everything", () => {
    const { unmount } = render(
      <StaticInterfaceLevelProvider level="essentials">
        <StatusUpdateChip latest={latest} reminder={undefined} />
      </StaticInterfaceLevelProvider>
    )
    expect(screen.getByText('On track')).toBeVisible()
    unmount()
    render(
      <StaticInterfaceLevelProvider level="everything">
        <StatusUpdateChip latest={null} reminder={undefined} />
      </StaticInterfaceLevelProvider>
    )
    expect(screen.getByText('No update yet')).toBeVisible()
  })
})

describe('a password-protected export', () => {
  function renderExport(level: InterfaceLevel) {
    installNexusApi({})
    render(
      <ToastProvider>
        <StaticInterfaceLevelProvider level={level}>
          <ExportProjectDialog project={project} onClose={vi.fn()} />
        </StaticInterfaceLevelProvider>
      </ToastProvider>
    )
  }

  it('is offered from Standard', () => {
    renderExport('essentials')
    expect(screen.queryByLabelText('Protect with a password')).toBeNull()
  })

  it('shows at Standard', () => {
    renderExport('standard')
    expect(screen.getByLabelText('Protect with a password')).toBeVisible()
  })
})

describe('Fill my day', () => {
  function renderFill(level: InterfaceLevel) {
    installNexusApi({})
    render(
      <ToastProvider>
        <StaticInterfaceLevelProvider level={level}>
          <FillDayButton date="2026-10-19" />
        </StaticInterfaceLevelProvider>
      </ToastProvider>
    )
  }

  it('waits for Standard', () => {
    renderFill('essentials')
    expect(screen.queryByRole('button', { name: 'Fill my day' })).toBeNull()
  })

  it('shows at Standard', () => {
    renderFill('standard')
    expect(screen.getByRole('button', { name: 'Fill my day' })).toBeVisible()
  })
})

describe('Project settings at each level', () => {
  const settingsProject = {
    ...project,
    path: null,
    color: '#3b82f6',
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: 0,
    lastActivity: null,
    hasAutomationToken: false,
    aiProfile: 'auto'
  } as RendererProject

  function renderSettings(
    level: InterfaceLevel,
    overrides: Partial<NexusAPI> = {},
    projectOverrides: Partial<RendererProject> = {}
  ) {
    installNexusApi({
      ...baseApi,
      getNewProjectDefaults: async () => ({ ok: true, value: { colors: [] } as never }),
      getProjectAutoDispatchConfig: async () => ({ ok: false, error: 'not needed' }),
      getProjectAISettings: async () => ({ ok: false, error: 'not needed' }),
      getPlanningLabels: async () => ({ ok: true, value: [] }),
      getPlanningTaskTypes: async () => ({ ok: true, value: [] }),
      getPlanningFields: async () => ({ ok: true, value: [] }),
      getPlanningRules: async () => ({ ok: true, value: [] }),
      ...overrides
    })
    render(
      shell(
        <ProjectSettingsDialog
          project={{ ...settingsProject, ...projectOverrides }}
          onClose={() => undefined}
          onChanged={() => undefined}
        />,
        level
      )
    )
  }

  const heading = (name: string) => screen.queryByRole('heading', { name, level: 3 })

  it('keeps to the everyday groups at Essentials, and says more is hidden', async () => {
    renderSettings('essentials')
    expect(await screen.findByRole('heading', { name: 'Labels', level: 3 })).toBeVisible()
    for (const name of ['Task types', 'Fields', 'Estimates', 'GitHub', 'Rules', 'Budget'])
      expect(heading(name), name).toBeNull()
    expect(screen.queryByLabelText('Stage')).toBeNull()
    expect(
      screen.getByText('Settings this project doesn’t use yet are hidden at Essentials.')
    ).toBeVisible()
  })

  it('adds the planning groups at Standard and the rest at Everything', async () => {
    renderSettings('standard')
    expect(await screen.findByRole('heading', { name: 'Task types', level: 3 })).toBeVisible()
    expect(heading('Estimates')).toBeVisible()
    expect(heading('Rules')).toBeNull()
  })

  it('shows every group at Everything', async () => {
    renderSettings('everything')
    expect(await screen.findByRole('heading', { name: 'Rules', level: 3 })).toBeVisible()
    expect(heading('Budget')).toBeVisible()
    expect(heading('GitHub')).toBeVisible()
  })

  it('shows a group at Essentials once the project uses it', async () => {
    renderSettings('essentials', {
      getPlanningTaskTypes: async () => ({
        ok: true,
        value: [{ id: 'bug', projectId: 'p1', name: 'Bug', icon: 'bug', order: 0 }] as never
      })
    })
    expect(await screen.findByRole('heading', { name: 'Task types', level: 3 })).toBeVisible()
    expect(heading('Rules')).toBeNull()
  })

  it('says settings are hidden at Standard while the project leaves some unused', async () => {
    renderSettings('standard')
    expect(await screen.findByRole('heading', { name: 'Task types', level: 3 })).toBeVisible()
    expect(
      screen.getByText('Settings this project doesn’t use yet are hidden at Standard.')
    ).toBeVisible()
  })

  it('says nothing is hidden when the project uses every group', async () => {
    renderSettings(
      'standard',
      {
        getPlanningTaskTypes: async () => ({
          ok: true,
          value: [{ id: 'bug', projectId: 'p1', name: 'Bug', icon: 'bug', order: 0 }] as never
        }),
        getPlanningFields: async () => ({ ok: true, value: [{ id: 'f1' }] as never }),
        getPlanningRules: async () => ({ ok: true, value: [{ id: 'r1' }] as never }),
        getBudget: async () => ({ ok: true, value: { amount: 50000 } as never })
      },
      {
        stage: 'active',
        updateReminder: { cadence: 'weekly', weekday: 1, since: '2026-01-05' },
        triageCaptures: true,
        githubRepository: 'acme/shop',
        estimateUnit: 'hours'
      }
    )
    expect(await screen.findByRole('heading', { name: 'Rules', level: 3 })).toBeVisible()
    expect(heading('Budget')).toBeVisible()
    expect(heading('GitHub')).toBeVisible()
    expect(screen.queryByText(/doesn’t use yet are hidden/)).toBeNull()
  })

  it('says nothing at Everything', async () => {
    renderSettings('everything')
    expect(await screen.findByRole('heading', { name: 'Rules', level: 3 })).toBeVisible()
    expect(screen.queryByText(/doesn’t use yet are hidden/)).toBeNull()
  })
})
