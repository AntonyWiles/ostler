// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PlanTab } from '@renderer/views/workspace/PlanTab'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import { StaticPeopleProvider } from '@renderer/context/PeopleContext'
import type {
  ItemLinkInfo,
  LibraryItem,
  OstlerAPI,
  ProjectStateUpdate,
  RendererProject
} from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { cleanWhiteboardObject, type WhiteboardObjectInput } from '@shared/whiteboard/model'
import { RENDERER_DEFAULT_CONFIG } from '../../fixtures/ostler-api'
import { renderPlanningWorkspace } from '../../fixtures/planning-workspace'

vi.mock('@renderer/context/OstlerContext', () => ({
  useOstler: () => ({ projects: [], refreshProjects: async () => {} })
}))

vi.mock('@renderer/views/project-detail/ProjectBriefCard', () => ({
  ProjectBriefCard: () => null
}))

const project = {
  id: 'p1',
  name: 'Alpha',
  path: null,
  color: '#2563EB',
  hasAutomationToken: false,
  stage: 'planning'
} as unknown as RendererProject

function board(id: string, title: string, updatedAt = '2026-10-26T10:00:00.000Z'): LibraryItem {
  return {
    id,
    projectId: 'p1',
    kind: 'whiteboard',
    title,
    summary: '',
    body: '',
    url: null,
    file: null,
    aiAccess: 'full',
    isPrimaryBrief: false,
    tags: [],
    revision: 1,
    createdAt: updatedAt,
    updatedAt,
    archivedAt: null
  } as unknown as LibraryItem
}

/** A Library holding whiteboards, made and opened through the fake API. */
function whiteboardApi(
  boards: LibraryItem[],
  options: {
    missing?: boolean
    objects?: WhiteboardObjectInput[]
    links?: ItemLinkInfo[]
    openExternalLink?: OstlerAPI['openExternalLink']
  } = {}
) {
  const listeners = new Set<(update: ProjectStateUpdate) => void>()
  const created: string[] = []
  const api: Partial<OstlerAPI> = {
    getConfig: async () => ({ ok: true, value: RENDERER_DEFAULT_CONFIG }),
    listLibraryItems: async () => ({ ok: true, value: [...boards] }),
    createWhiteboard: async (_projectId, input) => {
      const item = board(`wb${boards.length + 1}`, input.title)
      boards.push(item)
      created.push(input.title)
      for (const listener of listeners) {
        listener({ projectId: 'p1', field: 'library', data: null } as ProjectStateUpdate)
      }
      return { ok: true, value: { item, objects: [] } }
    },
    getWhiteboard: async (_projectId, id) => {
      const item = boards.find((each) => each.id === id)
      if (!item || options.missing) {
        return { ok: false, error: t('errors:whiteboard.notAWhiteboard') }
      }
      const objects = (options.objects ?? []).map((object) => ({
        ...object,
        createdAt: '',
        updatedAt: ''
      }))
      return { ok: true, value: { item, objects } }
    },
    saveWhiteboard: async (_projectId, id) => ({
      ok: true,
      value: { item: boards.find((each) => each.id === id)!, savedAt: '' }
    }),
    getShareState: async () => ({ ok: true, value: null }),
    resolveItemLinks: async () => ({ ok: true, value: options.links ?? [] }),
    ...(options.openExternalLink ? { openExternalLink: options.openExternalLink } : {}),
    onProjectStateChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return { api, created }
}

/** Shows where the app is, and drops the query as the task drawer's route does. */
function Where() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <p data-testid="where">{location.pathname + location.search}</p>
      <button type="button" onClick={() => navigate('/projects/p1/plan/task/w1')}>
        Open a task
      </button>
    </>
  )
}

async function renderPlan(api: Partial<OstlerAPI>, entry = '/projects/p1/plan') {
  const ws = await renderPlanningWorkspace({ projectId: 'p1', api })
  return render(
    <StaticPeopleProvider people={[]}>
      <MemoryRouter initialEntries={[entry]}>
        <StaticFeaturesProvider value={{ agents: false, ai: false }}>
          <PlanTab
            project={project}
            ws={ws}
            features={{ hasFolder: false, agents: false, ai: false }}
            suggestTasks={{ busy: false, start: () => {} }}
          />
          <Where />
        </StaticFeaturesProvider>
      </MemoryRouter>
    </StaticPeopleProvider>
  )
}

const where = () => screen.getByTestId('where').textContent
const entry = () => screen.getByRole('button', { name: /^Whiteboards/ })
const boardHeading = (name: string) => screen.findByRole('heading', { level: 2, name })

describe('Plan, Whiteboards', () => {
  it('lists the Whiteboards entry below the steps, not as a step', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas'), board('wb2', 'Map')])
    await renderPlan(api)

    const steps = screen.getByRole('navigation', { name: 'Plan steps' })
    const names = within(steps)
      .getAllByRole('button')
      .map((button) => button.textContent)
    expect(names.some((name) => name?.startsWith('Whiteboards'))).toBe(false)
    expect(names.at(-1)).toMatch(/^StartTo do4 steps to go$/)
    expect(steps.compareDocumentPosition(entry()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(entry()).not.toHaveTextContent('To do')
    expect(entry()).not.toHaveTextContent('Done')
    expect(await within(entry()).findByText('2 whiteboards')).toBeInTheDocument()
  })

  it('lists whiteboards newest first, and makes Whiteboard 1 then Whiteboard 2', async () => {
    const { api, created } = whiteboardApi([])
    await renderPlan(api)

    fireEvent.click(entry())
    expect(entry()).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('heading', { level: 2, name: 'Whiteboards' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'No whiteboards yet' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'New whiteboard' }))
    expect(await boardHeading('Whiteboard 1')).toBeInTheDocument()
    expect(where()).toBe('/projects/p1/plan?whiteboard=wb1')

    fireEvent.click(screen.getByRole('button', { name: 'Back to the plan' }))
    fireEvent.click(await screen.findByRole('button', { name: 'New whiteboard' }))
    expect(await boardHeading('Whiteboard 2')).toBeInTheDocument()
    expect(created).toEqual(['Whiteboard 1', 'Whiteboard 2'])

    fireEvent.click(screen.getByRole('button', { name: 'Back to the plan' }))
    const rows = await screen.findAllByRole('button', { name: /^Open Whiteboard/ })
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Open Whiteboard 1',
      'Open Whiteboard 2'
    ])
  })

  it('opens a whiteboard over the whole page and puts it in the address', async () => {
    const { api } = whiteboardApi([
      board('wb1', 'Old', '2026-10-01T10:00:00.000Z'),
      board('wb2', 'New', '2026-10-20T10:00:00.000Z')
    ])
    await renderPlan(api)

    fireEvent.click(entry())
    const rows = await screen.findAllByRole('button', { name: /^Open (New|Old)$/ })
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['Open New', 'Open Old'])
    fireEvent.click(screen.getByRole('button', { name: 'Open Old' }))

    expect(await boardHeading('Old')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Plan steps' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Whiteboards/ })).not.toBeInTheDocument()
    expect(where()).toBe('/projects/p1/plan?whiteboard=wb1')
  })

  it('goes back to the list with Back to the plan, removing the parameter', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas')])
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')
    expect(await boardHeading('Ideas')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to the plan' }))

    expect(where()).toBe('/projects/p1/plan')
    expect(entry()).toHaveAttribute('aria-current', 'true')
    expect(await screen.findByRole('button', { name: 'Open Ideas' })).toBeInTheDocument()
  })

  it('opens the whiteboard the address names', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas'), board('wb2', 'Map')])
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb2')

    expect(await boardHeading('Map')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Whiteboard: Map' })).toBeInTheDocument()
  })

  it('keeps the whiteboard open when the parameter goes', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas')])
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')
    expect(await boardHeading('Ideas')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open a task' }))

    expect(where()).toBe('/projects/p1/plan/task/w1')
    expect(screen.getByRole('heading', { level: 2, name: 'Ideas' })).toBeInTheDocument()
  })

  it('makes one whiteboard and opens it for ?newWhiteboard=1', async () => {
    const { api, created } = whiteboardApi([board('wb1', 'Whiteboard 1')])
    await renderPlan(api, '/projects/p1/plan?newWhiteboard=1')

    expect(await boardHeading('Whiteboard 2')).toBeInTheDocument()
    expect(where()).toBe('/projects/p1/plan?whiteboard=wb2')
    expect(created).toEqual(['Whiteboard 2'])

    fireEvent.click(screen.getByRole('button', { name: 'Back to the plan' }))
    expect(entry()).toHaveAttribute('aria-current', 'true')
    expect(await screen.findByRole('button', { name: 'Open Whiteboard 2' })).toBeInTheDocument()
    expect(created).toEqual(['Whiteboard 2'])
  })

  it('says so when the whiteboard is not there, with a way back', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas')], { missing: true })
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')

    expect(
      await screen.findByRole('heading', { name: "This whiteboard isn't here any more" })
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the plan' }))
    expect(where()).toBe('/projects/p1/plan')
    expect(await screen.findByRole('button', { name: 'Open Ideas' })).toBeInTheDocument()
  })
})

describe('Plan, opening a whiteboard object’s link (prompt 12)', () => {
  const PROJECT = '11111111-2222-4333-8444-555555555555'
  const TASK = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
  const TASK_LINK = `ostler://task/${PROJECT}/${TASK}`
  const note = (link: string) =>
    cleanWhiteboardObject({
      id: 'n',
      kind: 'note',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      z: 1,
      text: 'Buy milk',
      link
    })
  const taskInfo = (exists: boolean): ItemLinkInfo =>
    ({
      kind: 'task',
      projectId: PROJECT,
      id: TASK,
      exists,
      title: 'Fix the header'
    }) as ItemLinkInfo

  /** Presses O on the board's one note. */
  async function openTheLink() {
    const object = await screen.findByRole('button', { name: /^Note: Buy milk/ })
    act(() => object.focus())
    fireEvent.keyDown(object, { key: 'o' })
  }

  it('opens a linked task in its drawer, and the board stays open under it', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas')], {
      objects: [note(TASK_LINK)],
      links: [taskInfo(true)]
    })
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')
    await openTheLink()

    await waitFor(() => expect(where()).toBe(`/projects/${PROJECT}/tasks/${TASK}`))
    expect(screen.getByRole('heading', { level: 2, name: 'Ideas' })).toBeInTheDocument()
  })

  it('stays put for a deleted item', async () => {
    const { api } = whiteboardApi([board('wb1', 'Ideas')], {
      objects: [note(TASK_LINK)],
      links: [taskInfo(false)]
    })
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')
    await screen.findByRole('button', { name: 'Note: Buy milk, linked to a deleted item' })
    await openTheLink()
    await act(async () => {})

    expect(where()).toBe('/projects/p1/plan?whiteboard=wb1')
  })

  it('opens a web address in the browser', async () => {
    const openExternalLink = vi.fn(async () => ({ ok: true as const, value: undefined }))
    const { api } = whiteboardApi([board('wb1', 'Ideas')], {
      objects: [note('https://example.com/plans')],
      openExternalLink
    })
    await renderPlan(api, '/projects/p1/plan?whiteboard=wb1')
    await openTheLink()

    await waitFor(() => expect(openExternalLink).toHaveBeenCalledWith('https://example.com/plans'))
    expect(where()).toBe('/projects/p1/plan?whiteboard=wb1')
  })
})
