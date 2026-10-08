// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { OverviewTab } from '@renderer/views/workspace/OverviewTab'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import type { PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import type { AIProjectBrief, PlanningWorkItem, RendererProject } from '@shared/nexus-api'
import { RENDERER_DEFAULT_CONFIG } from '../../fixtures/nexus-api'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'

vi.mock('@renderer/context/NexusContext', () => ({
  useNexus: () => ({ projects: [], refreshProjects: async () => {} })
}))

const project = {
  id: 'p1',
  name: 'Alpha',
  path: null,
  color: '#2563EB',
  hasAutomationToken: false
} as unknown as RendererProject

const blocked = {
  id: 'w1',
  title: 'Stuck on the API',
  status: 'blocked'
} as PlanningWorkItem

const brief: AIProjectBrief = {
  schemaVersion: 1,
  promptVersion: 1,
  projectId: 'p1',
  generatedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  provider: 'openai',
  model: 'test-model',
  health: 'on-track',
  headline: 'Steady progress',
  summary: 'The board is moving.',
  nextActions: [],
  risks: [],
  assumptions: [],
  warnings: ["Images were sent as descriptions: this model can't read images."]
}

async function workspace(): Promise<PlanningWorkspace> {
  const base = await renderPlanningWorkspace({
    projectId: 'p1',
    api: {
      getConfig: async () => ({ ok: true, value: RENDERER_DEFAULT_CONFIG }),
      listLibraryItems: async () => ({ ok: true, value: [] }),
      getLibraryAiContextSummary: async () => ({ ok: false, error: 'none' }),
      getConversations: async () => ({ ok: true, value: [] })
    }
  })
  return withWorkspace(base, {
    blockedNow: [blocked],
    pendingQuestions: [
      { id: 'q1', question: 'Which database?', sessionTitle: 'Agent run 1' }
    ] as PlanningWorkspace['pendingQuestions'],
    reviewSessions: [{ id: 's1', title: 'Add login' }] as PlanningWorkspace['reviewSessions'],
    projectBrief: brief
  })
}

function renderOverview(ws: PlanningWorkspace, features: { agents: boolean; ai: boolean }) {
  return render(
    <MemoryRouter>
      <StaticFeaturesProvider value={features}>
        <OverviewTab
          project={project}
          ws={ws}
          features={{ ...features, hasFolder: false }}
          suggestTasks={{ busy: false, start: () => {} }}
        />
      </StaticFeaturesProvider>
    </MemoryRouter>
  )
}

describe('Overview', () => {
  it('shows its sections in order, with four stat tiles and no uppercase eyebrows', async () => {
    const ws = await workspace()
    renderOverview(ws, { agents: true, ai: true })

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual([
      'Needs you',
      'In progress',
      'Up next',
      'Milestones at a glance',
      'Project brief',
      'AI summary',
      'Notes chat',
      'Agent task prompt'
    ])
    const tiles = screen.getByRole('group', { name: 'Project numbers' })
    expect(
      within(tiles)
        .getAllByRole('term')
        .map((term) => term.textContent)
    ).toEqual(['Open', 'Done this week', 'Overdue', 'Average cycle time'])
    expect(screen.getByRole('button', { name: 'More numbers' })).toBeInTheDocument()
  })

  it('lists agent questions and reviews in Needs you while agents are on', async () => {
    const ws = await workspace()
    renderOverview(ws, { agents: true, ai: false })

    const needs = screen.getByRole('list', { name: 'Needs you' })
    expect(within(needs).getByText('Stuck on the API')).toBeInTheDocument()
    expect(within(needs).getByText('Which database?')).toBeInTheDocument()
    expect(within(needs).getByText('Add login')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Agent questions' })).toBeInTheDocument()
  })

  it('hides the agent parts while agents are off', async () => {
    const ws = await workspace()
    renderOverview(ws, { agents: false, ai: true })

    const needs = screen.getByRole('list', { name: 'Needs you' })
    expect(within(needs).getByText('Stuck on the API')).toBeInTheDocument()
    expect(within(needs).queryByText('Which database?')).toBeNull()
    expect(within(needs).queryByText('Add login')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Agent questions' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Agent task prompt' })).toBeNull()
  })

  it('shows the AI summary with its age and warnings only while AI is on', async () => {
    const ws = await workspace()
    const { unmount } = renderOverview(ws, { agents: false, ai: true })

    expect(screen.getByText(/Summary from about 3 hours ago/)).toBeInTheDocument()
    expect(screen.getByText(/Images were sent as descriptions/)).toBeInTheDocument()
    expect(screen.queryByText('Out of date')).toBeNull()
    unmount()

    renderOverview(ws, { agents: false, ai: false })
    expect(screen.queryByRole('heading', { name: 'AI summary' })).toBeNull()
    expect(screen.queryByRole('button', { name: /summary/i })).toBeNull()
  })

  it('marks a summary older than a day as out of date', async () => {
    const ws = await workspace()
    renderOverview(
      withWorkspace(ws, {
        projectBrief: { ...brief, generatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }
      }),
      { agents: false, ai: true }
    )
    expect(screen.getByText('Out of date')).toBeInTheDocument()
  })
})
