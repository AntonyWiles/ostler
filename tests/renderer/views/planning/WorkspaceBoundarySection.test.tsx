// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { HarnessProjectState, NexusWorkspaceComparison } from '@shared/nexus-api'
import { WorkspaceBoundarySection } from '@renderer/views/planning/WorkspaceBoundarySection'
import { ConfirmProvider } from '@renderer/ui'
import { installNexusApi } from '../../fixtures/nexus-api'

function comparison(humanControlAhead: number): NexusWorkspaceComparison {
  return {
    available: true,
    controlPath: 'C:/data/harness/control',
    controlBranch: 'nexus/control',
    controlCommit: 'abc1234',
    originBranch: 'main',
    originCommit: 'abc1234',
    relationship: 'equal',
    ahead: 0,
    behind: 0,
    changedFiles: 0,
    lastEqualAt: null,
    checkedAt: null,
    message: null,
    humanBranch: 'main',
    humanCommit: 'abc1234',
    humanWorkingTreeDirty: false,
    humanRelationship: humanControlAhead > 0 ? 'control-ahead' : 'equal',
    humanControlAhead,
    agentStartAllowed: true,
    agentStartMessage: null
  }
}

function renderSection(humanControlAhead: number) {
  installNexusApi()
  const harnessState = { projectId: 'project-one', taskQueue: [] } as unknown as HarnessProjectState
  render(
    <ConfirmProvider>
      <WorkspaceBoundarySection
        harnessState={harnessState}
        workspaceComparison={comparison(humanControlAhead)}
        workspaceComparisonBusy={false}
        refreshWorkspaceComparison={vi.fn(async () => {})}
        importHumanCheckoutIntoControl={vi.fn(async () => {})}
        openCodeWorkspace={vi.fn()}
        harnessBusy={false}
        workspaceSlotsFull={false}
        workspaceCapacity={{ used: 0, maximum: 4 }}
        startedSessionPrompt={null}
        copyStartedSessionPrompt={vi.fn(async () => true)}
        startSandboxedSession={vi.fn(async () => {})}
        setHarnessError={vi.fn()}
      />
    </ConfirmProvider>
  )
}

describe('WorkspaceBoundarySection', () => {
  it('offers to bring agent work home only while some is waiting', () => {
    // With nothing waiting, every press failed with "Your folder already has
    // all the agent work" and logged an error (13 presses in a monkey walk).
    renderSection(0)
    const name = { name: 'Bring agent work into your folder' }
    expect(screen.getByRole('button', name)).toBeDisabled()
    cleanup()

    renderSection(2)
    expect(screen.getByRole('button', name)).toBeEnabled()
  })
})
