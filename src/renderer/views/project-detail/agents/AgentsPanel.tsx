import {
  AINextTasksDraft,
  HarnessProjectState,
  HarnessReport,
  HarnessTask,
  NexusWorkspaceComparison,
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  WatchedProject
} from '@shared/nexus-api'
import { useState } from 'react'
import { AgentTaskMenuState, CodeWorkspaceRoot, NextTaskReviewItem } from '../types'
import { ProjectTasksCard } from './ProjectTasksCard'
import { AgentHarnessCard } from './AgentHarnessCard'
import { SessionReviewModal } from './SessionReviewModal'
import { AgentsSubTabNav, useAgentsSubTab } from './AgentsSubTabs'

interface AgentsPanelProps {
  id: string
  project: WatchedProject
  setProject: React.Dispatch<React.SetStateAction<WatchedProject | null>>
  refreshProjects: () => void
  planningWorkItems: PlanningWorkItem[]
  setPlanningWorkItems: React.Dispatch<React.SetStateAction<PlanningWorkItem[]>>
  planningMilestones: PlanningMilestone[]
  harnessState: HarnessProjectState | null
  setHarnessState: React.Dispatch<React.SetStateAction<HarnessProjectState | null>>
  harnessReport: HarnessReport | null
  workspaceComparison: NexusWorkspaceComparison | null
  workspaceComparisonBusy: boolean
  refreshWorkspaceComparison: () => Promise<void>
  importHumanCheckoutIntoControl: () => Promise<void>
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  planningLoadEpoch: React.MutableRefObject<number>
  loadProjectData: () => Promise<void>
  openPlanningTask: (task: PlanningWorkItem) => void
  updatePlanningTask: (
    task: PlanningWorkItem,
    updates: Parameters<typeof window.nexusAPI.updatePlanningWorkItem>[1]
  ) => Promise<PlanningWorkItem | null>
  queuePlanningTask: (task: PlanningWorkItem) => Promise<void>
  copyPlanningTaskHandoff: (task: PlanningWorkItem) => Promise<void>
  deletePlanningTask: (task: PlanningWorkItem) => Promise<void>
  canDeletePlanningTask: (task: PlanningWorkItem) => boolean
  hasAvailableHandoff: (task: PlanningWorkItem) => boolean
  projectedPlanningTaskStatus: (task: PlanningWorkItem) => PlanningWorkItemStatus
  setAgentTaskMenu: (menu: AgentTaskMenuState) => void
  setNextTasksDraft: (draft: AINextTasksDraft | null) => void
  setNextTaskReviews: (reviews: NextTaskReviewItem[]) => void
  setNextTasksBusy: (busy: boolean) => void
  setNextTasksError: (err: string | null) => void
  nextTasksBusy: boolean
  nextTasksDraft: AINextTasksDraft | null
  nextTasksError: string | null
  planningTaskBusy: boolean
  setPlanningTaskBusy: (busy: boolean) => void
  planningTaskError: string | null
  setPlanningTaskError: (err: string | null) => void
  planningTaskNotice: string | null
  setPlanningTaskNotice: (notice: string | null) => void
  navigate: (path: string) => void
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
}

export function AgentsPanel({
  id,
  project,
  setProject,
  refreshProjects,
  planningWorkItems,
  setPlanningWorkItems,
  planningMilestones,
  harnessState,
  setHarnessState,
  harnessReport,
  workspaceComparison,
  workspaceComparisonBusy,
  refreshWorkspaceComparison,
  importHumanCheckoutIntoControl,
  openCodeWorkspace,
  planningLoadEpoch,
  loadProjectData,
  openPlanningTask,
  updatePlanningTask,
  queuePlanningTask,
  copyPlanningTaskHandoff,
  deletePlanningTask,
  canDeletePlanningTask,
  hasAvailableHandoff,
  projectedPlanningTaskStatus,
  setAgentTaskMenu,
  setNextTasksDraft,
  setNextTaskReviews,
  setNextTasksBusy,
  setNextTasksError,
  nextTasksBusy,
  nextTasksDraft,
  nextTasksError,
  planningTaskBusy,
  setPlanningTaskBusy,
  planningTaskError,
  setPlanningTaskError,
  planningTaskNotice,
  setPlanningTaskNotice,
  navigate,
  runHarnessAction,
  harnessBusy,
  setHarnessBusy,
  harnessError,
  setHarnessError,
  harnessPort,
  setHarnessPort,
  startedSessionPrompt,
  resumeSessionPrompt,
  startSandboxedSession,
  startEmbeddedSession,
  nudgeHarnessTask,
  toggleHarnessTaskAutoContinue,
  changeHarnessTaskPriority,
  cancelHarnessTask
}: AgentsPanelProps) {
  const reviewSessions = harnessState?.reviewSessions ?? []
  const [activeSubTab, selectSubTab] = useAgentsSubTab(id)
  const [reviewingSessionId, setReviewingSessionId] = useState<string | null>(null)
  const reviewingSession = reviewingSessionId
    ? [...(harnessState?.activeSessions ?? []), ...reviewSessions].find(
        (session) => session.id === reviewingSessionId
      )
    : undefined

  return (
    <div className="nexus-agents-layout">
      <AgentsSubTabNav activeSubTab={activeSubTab} selectSubTab={selectSubTab} />

      <div className="nexus-agents-content">
        {activeSubTab === 'tasks' && (
          <ProjectTasksCard
            id={id}
            project={project}
            planningWorkItems={planningWorkItems}
            setPlanningWorkItems={setPlanningWorkItems}
            planningMilestones={planningMilestones}
            harnessState={harnessState}
            setHarnessState={setHarnessState}
            reviewSessions={reviewSessions}
            planningLoadEpoch={planningLoadEpoch}
            loadProjectData={loadProjectData}
            openPlanningTask={openPlanningTask}
            updatePlanningTask={updatePlanningTask}
            queuePlanningTask={queuePlanningTask}
            copyPlanningTaskHandoff={copyPlanningTaskHandoff}
            deletePlanningTask={deletePlanningTask}
            canDeletePlanningTask={canDeletePlanningTask}
            hasAvailableHandoff={hasAvailableHandoff}
            projectedPlanningTaskStatus={projectedPlanningTaskStatus}
            setAgentTaskMenu={setAgentTaskMenu}
            setNextTasksDraft={setNextTasksDraft}
            setNextTaskReviews={setNextTaskReviews}
            setNextTasksBusy={setNextTasksBusy}
            setNextTasksError={setNextTasksError}
            nextTasksBusy={nextTasksBusy}
            nextTasksDraft={nextTasksDraft}
            nextTasksError={nextTasksError}
            planningTaskBusy={planningTaskBusy}
            setPlanningTaskBusy={setPlanningTaskBusy}
            planningTaskError={planningTaskError}
            setPlanningTaskError={setPlanningTaskError}
            planningTaskNotice={planningTaskNotice}
            setPlanningTaskNotice={setPlanningTaskNotice}
            navigate={navigate}
            openSessionReview={setReviewingSessionId}
          />
        )}

        {activeSubTab !== 'tasks' && harnessState && (
          <AgentHarnessCard
            section={activeSubTab}
            id={id}
            project={project}
            setProject={setProject}
            refreshProjects={refreshProjects}
            harnessState={harnessState}
            harnessReport={harnessReport}
            workspaceComparison={workspaceComparison}
            workspaceComparisonBusy={workspaceComparisonBusy}
            refreshWorkspaceComparison={refreshWorkspaceComparison}
            importHumanCheckoutIntoControl={importHumanCheckoutIntoControl}
            openCodeWorkspace={openCodeWorkspace}
            planningWorkItems={planningWorkItems}
            planningMilestones={planningMilestones}
            openPlanningTask={openPlanningTask}
            copyPlanningTaskHandoff={copyPlanningTaskHandoff}
            setAgentTaskMenu={setAgentTaskMenu}
            loadProjectData={loadProjectData}
            runHarnessAction={runHarnessAction}
            harnessBusy={harnessBusy}
            setHarnessBusy={setHarnessBusy}
            harnessError={harnessError}
            setHarnessError={setHarnessError}
            harnessPort={harnessPort}
            setHarnessPort={setHarnessPort}
            startedSessionPrompt={startedSessionPrompt}
            resumeSessionPrompt={resumeSessionPrompt}
            startSandboxedSession={startSandboxedSession}
            startEmbeddedSession={startEmbeddedSession}
            nudgeHarnessTask={nudgeHarnessTask}
            toggleHarnessTaskAutoContinue={toggleHarnessTaskAutoContinue}
            changeHarnessTaskPriority={changeHarnessTaskPriority}
            cancelHarnessTask={cancelHarnessTask}
            openSessionReview={setReviewingSessionId}
          />
        )}

        {activeSubTab !== 'tasks' && !harnessState && (
          <p className="nexus-project-detail-empty">Harness data isn't available for this project yet.</p>
        )}
      </div>

      {reviewingSession && (
        <SessionReviewModal
          id={id}
          session={reviewingSession}
          harnessBusy={harnessBusy}
          setHarnessError={setHarnessError}
          openCodeWorkspace={openCodeWorkspace}
          runHarnessAction={runHarnessAction}
          onClose={() => setReviewingSessionId(null)}
        />
      )}
    </div>
  )
}
