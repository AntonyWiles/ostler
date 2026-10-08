// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GoalsMilestonesPanel } from '@renderer/views/planning/GoalsMilestonesPanel'
import type { PlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import type { PlanningGoal, PlanningMilestone } from '@shared/nexus-api'
import { renderPlanningWorkspace, withWorkspace } from '../../fixtures/planning-workspace'
import { StaticFeaturesProvider } from '@renderer/navigation/features'

describe('GoalsMilestonesPanel', async () => {
  // The real workspace, loaded with these goals and milestones through the API.
  const createMockWorkspace = async (
    data: { goals?: PlanningGoal[]; milestones?: PlanningMilestone[] } = {},
    overrides: Partial<PlanningWorkspace> = {}
  ): Promise<PlanningWorkspace> => {
    const base = await renderPlanningWorkspace({
      projectId: 'proj-1',
      api: {
        getPlanningGoals: async () => ({ ok: true, value: data.goals ?? [] }),
        getPlanningMilestones: async () => ({ ok: true, value: data.milestones ?? [] })
      }
    })
    return withWorkspace(base, overrides)
  }

  it('renders empty states when no goals or milestones exist', async () => {
    const ws = await createMockWorkspace()
    render(<GoalsMilestonesPanel ws={ws} />)

    expect(screen.getByText('No goals yet.')).toBeInTheDocument()
    expect(screen.getByText('No milestones yet.')).toBeInTheDocument()
  })

  it('renders goals and handles AI breakdown and status change', async () => {
    const mockGoals: PlanningGoal[] = [
      {
        id: 'goal-1',
        projectId: 'proj-1',
        title: 'Launch v1',
        outcome: 'Ship initial release to users',
        status: 'active',
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ]

    const breakDownGoal = vi.fn()
    const setGoalStatus = vi.fn()
    const setCreateMode = vi.fn()

    const ws = await createMockWorkspace(
      { goals: mockGoals },
      { breakDownGoal, setGoalStatus, setCreateMode }
    )

    render(
      <StaticFeaturesProvider value={{ agents: false, ai: true }}>
        <GoalsMilestonesPanel ws={ws} />
      </StaticFeaturesProvider>
    )

    expect(screen.getByText('Launch v1')).toBeInTheDocument()
    expect(screen.getByText('Ship initial release to users')).toBeInTheDocument()

    // Test break down with AI button
    fireEvent.click(screen.getByRole('button', { name: 'Break down with AI…' }))
    expect(breakDownGoal).toHaveBeenCalledWith(mockGoals[0])

    // Test goal status change
    const goalSelect = screen.getByLabelText('Goal status Launch v1')
    fireEvent.change(goalSelect, { target: { value: 'achieved' } })
    expect(setGoalStatus).toHaveBeenCalledWith(mockGoals[0], 'achieved')

    // Test add goal button
    const addButtons = screen.getAllByRole('button', { name: '+ Add…' })
    fireEvent.click(addButtons[0])
    expect(setCreateMode).toHaveBeenCalledWith('goal')
  })

  it('renders milestones and handles status change', async () => {
    const mockGoals: PlanningGoal[] = [
      {
        id: 'goal-1',
        projectId: 'proj-1',
        title: 'Launch v1',
        outcome: '',
        status: 'active',
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ]

    const mockMilestones: PlanningMilestone[] = [
      {
        id: 'ms-1',
        projectId: 'proj-1',
        goalId: 'goal-1',
        name: 'Sprint 1 - Core UI',
        outcome: '',
        successCriteria: [],
        targetDate: '2026-09-01',
        status: 'planned',
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ]

    const setMilestoneStatus = vi.fn()
    const setCreateMode = vi.fn()

    const ws = await createMockWorkspace(
      { goals: mockGoals, milestones: mockMilestones },
      { setMilestoneStatus, setCreateMode }
    )

    render(<GoalsMilestonesPanel ws={ws} />)

    expect(screen.getByText('Sprint 1 - Core UI')).toBeInTheDocument()
    expect(screen.getByText(/Target 2026-09-01/)).toBeInTheDocument()
    expect(screen.getAllByText(/Launch v1/)).toHaveLength(2)

    // Test milestone status change
    const milestoneSelect = screen.getByLabelText('Milestone status Sprint 1 - Core UI')
    fireEvent.change(milestoneSelect, { target: { value: 'active' } })
    expect(setMilestoneStatus).toHaveBeenCalledWith(mockMilestones[0], 'active')

    // Test add milestone button
    const addButtons = screen.getAllByRole('button', { name: '+ Add…' })
    fireEvent.click(addButtons[1])
    expect(setCreateMode).toHaveBeenCalledWith('milestone')
  })
})
