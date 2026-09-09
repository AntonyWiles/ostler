import { handleIpc } from './handle-ipc'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  AIMasterPlanApproval,
  AIPlanTaskNode,
  AITaskSplitApproval,
  PlanningVerificationStatus,
  PlanningWorkItem,
  WatchedProject
} from '@shared/nexus-api'
import type { AIPlanningService } from '../services/ai-planning-service'
import type { TaskSplitJobService } from '../services/task-split-job-service'
import type { HarnessService } from '../services/harness-service'
import type { PlanningService } from '../services/planning-service'
import { assertDestinationProjectOutput } from '../services/ai-project-boundary'
export interface PlanningWorkflowHandlerDependencies {
  aiPlanningService: AIPlanningService
  taskSplitJobService: TaskSplitJobService
  harnessService: HarnessService
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  formatPlanningTaskDetails(item: PlanningWorkItem): string
  notifyHarnessState(project: WatchedProject): void
}
/** Registers multi-step plan generation, blocker, and verification workflows. */
export function registerPlanningWorkflowHandlers({
  aiPlanningService,
  taskSplitJobService,
  harnessService,
  planningService,
  getProject,
  formatPlanningTaskDetails,
  notifyHarnessState
}: PlanningWorkflowHandlerDependencies): void {
  handleIpc(
    IPC_CHANNELS.GENERATE_AI_MASTER_PLAN,
    async (_event, projectId: string, goalId: string) => {
      const project = getProject(projectId)
      const goal = planningService.getGoal(goalId)
      if (goal.projectId !== projectId) throw new Error('Planning goal belongs to another project')
      return await aiPlanningService.draftMasterPlan(
        projectId,
        project.name,
        goal,
        planningService.listWorkItems(projectId)
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.APPROVE_AI_MASTER_PLAN,
    async (
      _event,
      projectId: string,
      goalId: string,
      draftId: string,
      approval: AIMasterPlanApproval
    ) => {
      getProject(projectId)
      const draft = aiPlanningService.getMasterPlanDraft(projectId, draftId)
      if (draft.goalId !== goalId) throw new Error('AI master plan draft belongs to another goal')
      const includedPhases = approval.phases.filter((phase) => phase.included)
      if (includedPhases.length === 0) throw new Error('Approve at least one phase')
      assertDestinationProjectOutput({
        summary: approval.summary,
        phases: includedPhases
      })
      // Persist the approval: the split re-reads the stored draft, so without this
      // the human's edits and unchecked phases were silently ignored and the plan
      // was split from the AI's original, unapproved phase list.
      const approved = {
        ...draft,
        summary: approval.summary,
        auditFindings: approval.auditFindings,
        nonNegotiableRules: approval.nonNegotiableRules,
        phases: includedPhases.map(({ code, name, objective }) => ({ code, name, objective }))
      }
      aiPlanningService.saveMasterPlanDraft(approved)
      return approved
    }
  )
  handleIpc(
    IPC_CHANNELS.START_AI_TASK_SPLIT,
    async (_event, projectId: string, goalId: string, masterPlanDraftId: string) => {
      const project = getProject(projectId)
      const masterPlan = aiPlanningService.getMasterPlanDraft(projectId, masterPlanDraftId)
      if (masterPlan.goalId !== goalId)
        throw new Error('AI master plan draft belongs to another goal')
      // Returns as soon as the job is registered; the phases run in the background.
      return taskSplitJobService.start({
        projectId,
        projectName: project.name,
        goalId,
        masterPlanDraftId,
        summary: masterPlan.summary,
        rules: masterPlan.nonNegotiableRules,
        phases: masterPlan.phases
      })
    }
  )
  handleIpc(
    IPC_CHANNELS.GET_AI_TASK_SPLIT_JOB,
    async (_event, projectId: string, goalId: string) => {
      getProject(projectId)
      return taskSplitJobService.getJob(projectId, goalId)
    }
  )
  handleIpc(
    IPC_CHANNELS.RETRY_AI_TASK_SPLIT_PHASE,
    async (_event, jobId: string, phaseCode: string) =>
      taskSplitJobService.retryPhase(jobId, phaseCode)
  )
  handleIpc(IPC_CHANNELS.CANCEL_AI_TASK_SPLIT, async (_event, jobId: string) =>
    taskSplitJobService.cancel(jobId)
  )
  handleIpc(
    IPC_CHANNELS.GET_AI_TASK_SPLIT_DRAFT,
    async (_event, projectId: string, draftId: string) => {
      getProject(projectId)
      return aiPlanningService.getTaskSplitDraft(projectId, draftId)
    }
  )
  handleIpc(
    IPC_CHANNELS.CREATE_AGENT_PLAN_TASKS,
    async (
      _event,
      projectId: string,
      goalId: string,
      taskSplitDraftId: string,
      milestoneId: string | null,
      approval: AITaskSplitApproval
    ) => {
      const project = getProject(projectId)
      const draft = aiPlanningService.getTaskSplitDraft(projectId, taskSplitDraftId)
      if (draft.goalId !== goalId) throw new Error('AI task split draft belongs to another goal')
      assertDestinationProjectOutput({
        nodes: approval.nodes.filter((node) => node.included)
      })
      const includedCodes = new Set(
        approval.nodes.filter((node) => node.included).map((node) => node.code)
      )
      const editByCode = new Map(approval.nodes.map((node) => [node.code, node]))
      const applyApproval = (node: AIPlanTaskNode): AIPlanTaskNode | null => {
        if (!includedCodes.has(node.code)) return null
        const edit = editByCode.get(node.code)
        const subtasks = node.subtasks
          .map((child) => applyApproval(child))
          .filter((child): child is AIPlanTaskNode => child !== null)
        return {
          ...node,
          title: edit?.title ?? node.title,
          context: edit?.context ?? node.context,
          task: edit?.task ?? node.task,
          constraints: edit?.constraints ?? node.constraints,
          acceptanceCriteria: edit?.acceptanceCriteria ?? node.acceptanceCriteria,
          outOfScope: edit?.outOfScope ?? node.outOfScope,
          // A relies-on reference to a rejected (unchecked) node is dropped, not created dangling.
          reliesOn: (edit?.reliesOn ?? node.reliesOn).filter((code) => includedCodes.has(code)),
          priority: edit?.priority ?? node.priority,
          subtasks
        }
      }
      const phases = draft.phases
        .map((phase) => ({
          code: phase.code,
          name: phase.name,
          tasks: phase.tasks
            .map((task) => applyApproval(task))
            .filter((task): task is AIPlanTaskNode => task !== null)
        }))
        .filter((phase) => phase.tasks.length > 0)
      const created = planningService.createAgentPlanTasks(
        projectId,
        milestoneId,
        phases,
        `ai-plan-split:${taskSplitDraftId}`
      )
      // Queue every leaf node (no children) whose dependencies are already
      // satisfied. Parent/container nodes are never queued directly.
      for (const item of created) {
        if (item.status !== 'ready' || item.linkedHarnessTaskId) continue
        if (!planningService.isWorkItemEligibleForDispatch(projectId, item.id)) continue
        try {
          const handedOff = planningService.prepareHarnessHandoff(projectId, item.id)
          const taskId = handedOff.linkedHarnessTaskId
          if (!taskId) continue
          harnessService.addTask(
            project,
            handedOff.title,
            formatPlanningTaskDetails(handedOff),
            taskId,
            handedOff.priority,
            handedOff.id,
            handedOff.autoQueue
          )
        } catch (error) {
          console.error(`Failed to auto-queue agent plan task ${item.id}:`, error)
        }
      }
      notifyHarnessState(project)
      return created.map((item) => planningService.getWorkItem(item.id))
    }
  )
  handleIpc(IPC_CHANNELS.LIST_OPEN_BLOCKERS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listOpenBlockers(projectId)
  })
  handleIpc(
    IPC_CHANNELS.REPORT_BLOCKER,
    async (_event, workItemId: string, description: string, resolutionOptions: string[]) => {
      return planningService.reportBlocker(workItemId, description, 'human', resolutionOptions)
    }
  )
  handleIpc(
    IPC_CHANNELS.RESOLVE_BLOCKER,
    async (_event, blockerId: string, choice: string, note: string) => {
      const blocker = planningService.resolveBlocker(blockerId, choice, note, 'human')
      const item = planningService.getWorkItem(blocker.workItemId)
      try {
        notifyHarnessState(getProject(item.projectId))
      } catch {
        // Project may not have active harness monitoring; dispatch still
        // gets picked up on the next poll tick.
      }
      return blocker
    }
  )
  handleIpc(
    IPC_CHANNELS.REVIEW_TASK_STATUS,
    async (_event, projectId: string, workItemIds: string[]) => {
      const project = getProject(projectId)
      if (!Array.isArray(workItemIds) || workItemIds.length === 0) {
        throw new Error('Select at least one work item to review')
      }
      const items = workItemIds.slice(0, 20).map((workItemId) => {
        const item = planningService.getWorkItem(workItemId)
        if (item.projectId !== projectId)
          throw new Error('Planning work item belongs to another project')
        let sessionEvidence = ''
        if (item.linkedHarnessTaskId) {
          const task = harnessService
            .getState(project)
            .taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
          const sessionId = task?.claimedBy
          if (sessionId) {
            try {
              sessionEvidence = harnessService
                .getSessionTranscript(project, sessionId)
                .map((entry) => `[${entry.role}] ${entry.content}`)
                .join('\n')
                .slice(0, 12000)
            } catch {
              sessionEvidence = ''
            }
          }
        }
        const blockers = planningService
          .listBlockersForWorkItem(workItemId)
          .map((blocker) => `${blocker.status}: ${blocker.description}`)
        return {
          workItemId: item.id,
          title: item.title,
          status: item.status,
          verificationStatus: item.verificationStatus,
          sessionEvidence,
          blockers
        }
      })
      return await aiPlanningService.reviewTaskStatus(projectId, items)
    }
  )
  handleIpc(
    IPC_CHANNELS.ACCEPT_TASK_STATUS_REVIEW,
    async (
      _event,
      workItemId: string,
      verificationStatus: PlanningVerificationStatus,
      verificationNotes: string
    ) => {
      return planningService.updateVerification(workItemId, {
        verificationStatus,
        verifiedBy: 'ai-review',
        verificationNotes
      })
    }
  )
}
