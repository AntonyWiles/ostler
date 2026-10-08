// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanningCard } from '@renderer/views/planning/PlanningCard'
import type { PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import type { HarnessSession, PlanningWorkItem } from '@shared/nexus-api'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'
import { StaticFeaturesProvider } from '@renderer/navigation/features'
import type { ReactElement } from 'react'

const withAgents = (ui: ReactElement, ai = true) => (
  <StaticFeaturesProvider value={{ agents: true, ai }}>{ui}</StaticFeaturesProvider>
)

function workItem(overrides: Partial<PlanningWorkItem> = {}): PlanningWorkItem {
  return {
    id: 'wi-1',
    projectId: 'p1',
    title: 'Persist agent transcripts',
    description: '',
    status: 'ready',
    priority: 'medium',
    labels: [],
    acceptanceCriteria: [],
    dependencyIds: [],
    milestoneId: null,
    targetDate: null,
    autoQueue: false,
    linkedHarnessTaskId: null,
    createdAt: Date.now(),
    ...overrides
  } as unknown as PlanningWorkItem
}

let base: PlanningWorkspace

beforeEach(async () => {
  base = await renderPlanningWorkspace()
})

function workspace(overrides: Partial<PlanningWorkspace> = {}): PlanningWorkspace {
  return withWorkspace(base, overrides)
}

describe('PlanningCard signals', () => {
  it('says how many dependencies are still open, not just how many exist', () => {
    const blocker = workItem({ id: 'wi-2', title: 'Harness token rotation' })
    render(
      <PlanningCard
        item={workItem({ dependencyIds: ['wi-2', 'wi-3'] })}
        ws={workspace({ unmetDependencies: () => [blocker] })}
      />
    )
    const signal = screen.getByText('1 of 2 deps open')
    expect(signal).toBeTruthy()
    // The outstanding item is named on hover, so "what am I waiting for?" does
    // not require opening the drawer.
    expect(signal.getAttribute('title')).toContain('Harness token rotation')
  })

  it('reports dependencies as clear once they are all done', () => {
    render(
      <PlanningCard
        item={workItem({ dependencyIds: ['wi-2'] })}
        ws={workspace({ unmetDependencies: () => [] })}
      />
    )
    expect(screen.getByText('deps clear')).toBeTruthy()
  })

  it('flags a target date that has already passed', () => {
    render(<PlanningCard item={workItem({ targetDate: '2020-01-01' })} ws={workspace()} />)
    const due = screen.getByText(/Due 2020-01-01/)
    expect(due.className).toContain('is-overdue')
  })

  it('does not flag a completed item as overdue', () => {
    render(
      <PlanningCard
        item={workItem({ targetDate: '2020-01-01', status: 'done' })}
        ws={workspace({ projectedStatus: () => 'done' })}
      />
    )
    expect(screen.getByText(/Due 2020-01-01/).className).not.toContain('is-overdue')
  })

  it('surfaces open blockers reported against the item', () => {
    render(
      <PlanningCard
        item={workItem()}
        ws={workspace({ openBlockersByWorkItem: new Map([['wi-1', 2]]) })}
      />
    )
    expect(screen.getByText(/2 blockers/)).toBeTruthy()
  })

  it('renders no signal row when there is nothing to report', () => {
    const { container } = render(<PlanningCard item={workItem()} ws={workspace()} />)
    expect(container.querySelector('.nexus-planning-card-signals')).toBeNull()
  })

  it('shows column age as one compact token', () => {
    const twoDaysAgo = Date.now() - 2 * 86_400_000
    render(<PlanningCard item={workItem({ createdAt: twoDaysAgo })} ws={workspace()} />)
    expect(screen.getByText('2d')).toBeTruthy()
  })
})

describe('PlanningCard live agent', () => {
  const agent = (overrides: Partial<HarnessSession> = {}) =>
    ({
      id: 'sess-1',
      title: 'Agent one',
      status: 'active',
      blocked: false,
      provenance: 'embedded',
      lastUpdate: new Date().toISOString(),
      ...overrides
    }) as unknown as HarnessSession

  it('opens the transcript for the agent working this card', () => {
    const setTranscriptSessionId = vi.fn()
    render(
      withAgents(
        <PlanningCard
          item={workItem({ status: 'active', linkedHarnessTaskId: 'task-1' })}
          ws={workspace({ sessionForWorkItem: () => agent(), setTranscriptSessionId })}
        />
      )
    )

    fireEvent.click(screen.getByRole('button', { name: /Agent working/ }))

    expect(setTranscriptSessionId).toHaveBeenCalledWith('sess-1')
  })

  it('says the agent is waiting when it has asked a question', () => {
    render(
      withAgents(
        <PlanningCard
          item={workItem({ status: 'active', linkedHarnessTaskId: 'task-1' })}
          ws={workspace({ sessionForWorkItem: () => agent({ blocked: true }) })}
        />
      )
    )

    expect(screen.getByRole('button', { name: /Agent waiting on you/ })).toBeTruthy()
  })

  it('shows no agent controls or AI action while agents are off and AI is not set up', () => {
    render(
      <PlanningCard
        item={workItem({ status: 'ready' })}
        ws={workspace({ sessionForWorkItem: () => agent() })}
      />
    )

    expect(screen.queryByRole('button', { name: /Agent working/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Queue for agent' })).toBeNull()
    expect(screen.queryByRole('button', { name: /with AI/ })).toBeNull()
  })

  it('offers Queue for agent and Edit with AI when both are on', () => {
    render(withAgents(<PlanningCard item={workItem({ status: 'ready' })} ws={workspace()} />))

    expect(screen.getByRole('button', { name: 'Queue for agent' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /with AI/ })).toBeTruthy()
  })

  it('shows no watch control when no agent is on the item', () => {
    render(<PlanningCard item={workItem()} ws={workspace()} />)

    expect(screen.queryByRole('button', { name: /Agent working/ })).toBeNull()
  })
})
