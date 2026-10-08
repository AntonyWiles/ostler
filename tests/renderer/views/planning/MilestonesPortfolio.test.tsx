// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MilestonesPortfolio } from '@renderer/views/planning/MilestonesPortfolio'
import type { PlanningMilestone, PlanningWorkItem } from '@shared/nexus-api'
import { renderPlanningWorkspace } from '../../fixtures/planning-workspace'

const milestone: PlanningMilestone = {
  id: 'm1',
  projectId: 'proj-1',
  goalId: null,
  name: 'Launch',
  outcome: '',
  targetDate: null,
  successCriteria: [],
  status: 'complete',
  createdAt: 1,
  updatedAt: 1
}

const doneItem: PlanningWorkItem = {
  id: 'w1',
  projectId: 'proj-1',
  milestoneId: 'm1',
  title: 'Ship it',
  description: '',
  status: 'done',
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
  createdAt: 1,
  updatedAt: 1
}

describe('MilestonesPortfolio', () => {
  it('shows a complete milestone with every item done as complete instead of crashing', async () => {
    const ws = await renderPlanningWorkspace({
      projectId: 'proj-1',
      api: {
        getPlanningMilestones: async () => ({ ok: true, value: [milestone] }),
        getPlanningWorkItems: async () => ({ ok: true, value: [doneItem] }),
        getAIMilestoneAdvisory: async () => ({ ok: true, value: null })
      }
    })
    render(<MilestonesPortfolio ws={ws} />)

    expect(
      screen.getByText('Every linked item is done and the milestone is marked complete.')
    ).toBeInTheDocument()
  })
})
