import React from 'react'
import {
  HarnessProjectState,
  HarnessReport,
  HarnessTask,
  NexusWorkspaceComparison,
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  WatchedProject
} from '@shared/nexus-api'
import { assertResult } from '../../../utils/unwrap-result'
import { AgentTaskMenuState, CodeWorkspaceRoot } from '../types'
import { WorkspaceBoundarySection } from './WorkspaceBoundarySection'
import { ExecutionQueueSection } from './ExecutionQueueSection'
import { BlockersOverviewSection } from './BlockersOverviewSection'
import { HarnessSettingsSection } from './HarnessSettingsSection'
import { AgentsSubTab } from './AgentsSubTabs'

interface AgentHarnessCardProps {
  section: Exclude<AgentsSubTab, 'tasks'> | 'queue'
  id: string
  project: WatchedProject
  setProject: React.Dispatch<React.SetStateAction<WatchedProject | null>>
  refreshProjects: () => void
  harnessState: HarnessProjectState
  harnessReport: HarnessReport | null
  workspaceComparison: NexusWorkspaceComparison | null
  workspaceComparisonBusy: boolean
  refreshWorkspaceComparison: () => Promise<void>
  importHumanCheckoutIntoControl: () => Promise<void>
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  planningWorkItems: PlanningWorkItem[]
  planningMilestones: PlanningMilestone[]
  openPlanningTask: (task: PlanningWorkItem) => void
  copyPlanningTaskHandoff: (task: PlanningWorkItem) => Promise<void>
  setAgentTaskMenu: (menu: AgentTaskMenuState) => void
  loadProjectData: () => Promise<void>
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
  harnessBusy: boolean
  setHarnessBusy: (busy: boolean) => void
  harnessError: string | null
  setHarnessError: (err: string | null) => void
  harnessPort: number | null
  setHarnessPort: (port: number | null) => void
  startedSessionPrompt: string | null
  resumeSessionPrompt: (
    session: {
      id: string
      token: string
      workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
    },
    task: { title: string; details: string | null }
  ) => Promise<void>
  startSandboxedSession: () => Promise<void>
  startEmbeddedSession: (taskId: string) => Promise<void>
  nudgeHarnessTask: (taskId: string, direction: -1 | 1) => Promise<void>
  toggleHarnessTaskAutoContinue: (task: HarnessTask) => Promise<void>
  changeHarnessTaskPriority: (task: HarnessTask, priority: PlanningPriority) => Promise<void>
  cancelHarnessTask: (task: HarnessTask) => Promise<void>
  openSessionReview: (sessionId: string) => void
}

export function AgentHarnessCard({
  section,
  id,
  project,
  setProject,
  refreshProjects,
  harnessState,
  harnessReport,
  workspaceComparison,
  workspaceComparisonBusy,
  refreshWorkspaceComparison,
  importHumanCheckoutIntoControl,
  openCodeWorkspace,
  planningWorkItems,
  planningMilestones,
  openPlanningTask,
  copyPlanningTaskHandoff,
  setAgentTaskMenu,
  loadProjectData,
  runHarnessAction,
  harnessBusy,
  setHarnessBusy,
  harnessError,
  setHarnessError,
  harnessPort,
  startedSessionPrompt,
  resumeSessionPrompt,
  startSandboxedSession,
  startEmbeddedSession,
  nudgeHarnessTask,
  toggleHarnessTaskAutoContinue,
  changeHarnessTaskPriority,
  cancelHarnessTask,
  openSessionReview
}: AgentHarnessCardProps) {
  const reviewSessions = harnessState.reviewSessions ?? []
  const workspaceCapacity = harnessState.workspaceCapacity ?? { used: 0, maximum: 4 }
  const workspaceSlotsFull = workspaceCapacity.used >= workspaceCapacity.maximum
  const runnableHarnessTasks =
    harnessState.taskQueue.filter((task) => task.status === 'pending' && !task.reservedBy) ?? []

  const persistHarnessQueueOrder = async (orderedTaskIds: string[]) => {
    if (!id) return false
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.reorderHarnessTasks(id, orderedTaskIds)
      assertResult(result)
      await loadProjectData()
      return true
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to reorder queue')
      return false
    } finally {
      setHarnessBusy(false)
    }
  }

  const openCheckout = async (mode: 'vscode' | 'other') => {
    try {
      assertResult(await window.nexusAPI.openCheckout(project.path, mode))
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to open checkout')
    }
  }

  return (
    <div className="nexus-project-detail-card">
      <h2>Nexus Harness</h2>
      <p className="nexus-project-detail-harness-help">
        This panel is a monitor, not a control. Agent sessions drive the harness directly over the
        API below; Nexus records what happened and gives you emergency overrides and a place to
        answer agent questions.
      </p>
      {harnessError && (
        <div className="nexus-project-detail-harness-error" role="alert">
          <span>{harnessError}</span>
          <details className="nexus-open-checkout-menu">
            <summary className="btn btn-secondary">Open checkout</summary>
            <div role="menu">
              <button type="button" role="menuitem" onClick={() => void openCheckout('vscode')}>
                Visual Studio Code
              </button>
              <button type="button" role="menuitem" onClick={() => void openCheckout('other')}>
                Other…
              </button>
            </div>
          </details>
        </div>
      )}

      {section === 'workspace' && (
        <WorkspaceBoundarySection
          harnessState={harnessState}
          workspaceComparison={workspaceComparison}
          workspaceComparisonBusy={workspaceComparisonBusy}
          refreshWorkspaceComparison={refreshWorkspaceComparison}
          importHumanCheckoutIntoControl={importHumanCheckoutIntoControl}
          openCodeWorkspace={openCodeWorkspace}
          harnessBusy={harnessBusy}
          workspaceSlotsFull={workspaceSlotsFull}
          workspaceCapacity={workspaceCapacity}
          startedSessionPrompt={startedSessionPrompt}
          startSandboxedSession={startSandboxedSession}
          setHarnessError={setHarnessError}
        />
      )}

      {section === 'queue' && (
        <ExecutionQueueSection
          id={id}
          harnessState={harnessState}
          reviewSessions={reviewSessions}
          runnableHarnessTasks={runnableHarnessTasks}
          workspaceSlotsFull={workspaceSlotsFull}
          planningWorkItems={planningWorkItems}
          planningMilestones={planningMilestones}
          harnessBusy={harnessBusy}
          openPlanningTask={openPlanningTask}
          copyPlanningTaskHandoff={copyPlanningTaskHandoff}
          setAgentTaskMenu={setAgentTaskMenu}
          startSandboxedSession={startSandboxedSession}
          startEmbeddedSession={startEmbeddedSession}
          nudgeHarnessTask={nudgeHarnessTask}
          toggleHarnessTaskAutoContinue={toggleHarnessTaskAutoContinue}
          changeHarnessTaskPriority={changeHarnessTaskPriority}
          cancelHarnessTask={cancelHarnessTask}
          resumeSessionPrompt={resumeSessionPrompt}
          runHarnessAction={runHarnessAction}
          persistHarnessQueueOrder={persistHarnessQueueOrder}
          openSessionReview={openSessionReview}
        />
      )}

      {section === 'blockers' && (
        <BlockersOverviewSection
          projectId={id}
          planningWorkItems={planningWorkItems}
          openPlanningTask={openPlanningTask}
        />
      )}

      {section === 'settings' && (
        <HarnessSettingsSection
          id={id}
          project={project}
          setProject={setProject}
          refreshProjects={refreshProjects}
          harnessState={harnessState}
          harnessReport={harnessReport}
          harnessPort={harnessPort}
          harnessBusy={harnessBusy}
          setHarnessBusy={setHarnessBusy}
          setHarnessError={setHarnessError}
          runHarnessAction={runHarnessAction}
        />
      )}
    </div>
  )
}
