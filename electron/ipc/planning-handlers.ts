import { handleIpc } from './handle-ipc'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  AINextTaskApproval,
  AIPlanningSuggestionApproval,
  CreatePlanningBoardPresetInput,
  CreatePlanningDecisionInput,
  CreatePlanningGoalInput,
  CreatePlanningMilestoneInput,
  CreatePlanningWorkItemInput,
  HarnessTask,
  PlanningHarnessHandoff,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  UpdatePlanningBoardPresetInput,
  UpdatePlanningDecisionInput,
  UpdatePlanningGoalInput,
  UpdatePlanningMilestoneInput,
  UpdatePlanningWorkItemInput,
  WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import type { AIPlanningService } from '../services/ai-planning-service'
import type { EventDatabase } from '../services/event-database'
import type { GitReaderService } from '../services/git-reader'
import type { HarnessService } from '../services/harness-service'
import type { PlanningService } from '../services/planning-service'
import {
  assertDestinationProjectOutput,
  containsNexusSelfManagement
} from '../services/ai-project-boundary'
import { buildReadinessReport } from '../../src/shared/planning-readiness'
export interface PlanningHandlerDependencies {
  configStore: ConfigStore
  database: EventDatabase
  aiPlanningService: AIPlanningService
  gitReader: GitReaderService
  harnessService: HarnessService
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  queueWorkItemForHarness(
    project: WatchedProject,
    workItemId: string,
    options?: { allowUnmetDependencies?: boolean }
  ): {
    workItem: PlanningWorkItem
    task: HarnessTask
  }
  formatPlanningAgentHandoff(
    project: WatchedProject,
    item: PlanningWorkItem,
    task: HarnessTask,
    port: number
  ): string
  notifyHarnessState(project: WatchedProject): void
}
/** Registers planning CRUD, planning AI, readiness, and agent-handoff IPC. */
export function registerPlanningHandlers({
  configStore,
  database,
  aiPlanningService,
  gitReader,
  harnessService,
  planningService,
  getProject,
  queueWorkItemForHarness,
  formatPlanningAgentHandoff,
  notifyHarnessState
}: PlanningHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.GET_PLANNING_GOALS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listGoals(projectId)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_PLANNING_GOAL,
    async (_event, projectId: string, input: CreatePlanningGoalInput) => {
      getProject(projectId)
      return planningService.createGoal(projectId, input)
    }
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PLANNING_GOAL,
    async (_event, goalId: string, updates: UpdatePlanningGoalInput) => {
      return planningService.updateGoal(goalId, updates)
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_PLANNING_GOAL, async (_event, goalId: string) => {
    getProject(planningService.getGoal(goalId).projectId)
    planningService.deleteGoal(goalId)
    return undefined
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_MILESTONES, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listMilestones(projectId)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_PLANNING_MILESTONE,
    async (_event, projectId: string, input: CreatePlanningMilestoneInput) => {
      getProject(projectId)
      return planningService.createMilestone(projectId, input)
    }
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PLANNING_MILESTONE,
    async (_event, milestoneId: string, updates: UpdatePlanningMilestoneInput) => {
      return planningService.updateMilestone(milestoneId, updates)
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_PLANNING_MILESTONE, async (_event, milestoneId: string) => {
    // deleteMilestone resolves the milestone, checks its project is still
    // registered, and refuses while work items still point at it.
    planningService.deleteMilestone(milestoneId)
    return undefined
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_WORK_ITEMS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listWorkItems(projectId)
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_WORK_ITEM_METRICS, async (_event, workItemId: string) => {
    return planningService.getWorkItemMetrics(workItemId)
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_STATUS_TRANSITIONS, async (_event, workItemId: string) => {
    return planningService.listStatusTransitions(workItemId)
  })
  handleIpc(
    IPC_CHANNELS.GET_PLANNING_LATEST_STATUS_CHANGES,
    async (_event, projectId: string) => {
      getProject(projectId)
      return planningService.latestStatusChanges(projectId)
    }
  )
  handleIpc(IPC_CHANNELS.GET_PLANNING_MILESTONE_METRICS, async (_event, milestoneId: string) => {
    return planningService.getMilestoneMetrics(milestoneId)
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_READINESS, async (_event, milestoneId: string) => {
    const milestone = configStore
      .get()
      .projects.flatMap((project) => planningService.listMilestones(project.id))
      .find((candidate) => candidate.id === milestoneId)
    if (!milestone) throw new Error('Milestone was not found')
    const items = planningService
      .listWorkItems(milestone.projectId)
      .filter((item) => item.milestoneId === milestoneId)
    const harness = harnessService.getState(getProject(milestone.projectId))
    const git = await gitReader.getState(
      milestone.projectId,
      getProject(milestone.projectId).path,
      configStore.get().git.maxCommitsToFetch
    )
    const metrics = new Map(
      items.map((item) => [item.id, planningService.getWorkItemMetrics(item.id)])
    )
    return buildReadinessReport(milestoneId, {
      items,
      metrics,
      reviewCount: harness.reviewSessions.length,
      pendingQuestionCount: harness.questions.filter((question) => question.status === 'pending')
        .length,
      gitDirty:
        git.workingTreeStatus.modified +
          git.workingTreeStatus.untracked +
          git.workingTreeStatus.staged >
        0,
      gitConflicted: git.workingTreeStatus.conflicted
    })
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_PROJECT_METRICS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.getProjectMetrics(projectId)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, input: CreatePlanningWorkItemInput) => {
      getProject(projectId)
      return planningService.createWorkItem(projectId, input)
    }
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PLANNING_WORK_ITEM,
    async (_event, workItemId: string, updates: UpdatePlanningWorkItemInput) => {
      const workItem = planningService.updateWorkItem(workItemId, updates)
      if (updates.priority && workItem.linkedHarnessTaskId) {
        const project = getProject(workItem.projectId)
        const linkedTask = harnessService
          .getState(project)
          .taskQueue.find((task) => task.id === workItem.linkedHarnessTaskId)
        if (linkedTask && linkedTask.status !== 'cancelled') {
          harnessService.setTaskPriority(project, linkedTask.id, updates.priority, workItem.id)
          notifyHarnessState(project)
        }
      }
      // Eagerly re-evaluate the dispatch queue instead of waiting for the next
      // poll tick — a status flip to 'done' may unblock other plan tasks now.
      if (updates.status === 'done') {
        try {
          notifyHarnessState(getProject(workItem.projectId))
        } catch {
          // Project may not have active harness monitoring; dispatch still
          // gets picked up on the next poll tick.
        }
      }
      return workItem
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_PLANNING_WORK_ITEM, async (_event, workItemId: string) => {
    const item = planningService.getWorkItem(workItemId)
    if (item.linkedHarnessTaskId) {
      const project = getProject(item.projectId)
      const linkedTask = harnessService
        .getState(project)
        .taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
      if (linkedTask && linkedTask.status !== 'cancelled') {
        throw new Error('Active or queued agent work cannot be deleted; cancel it first')
      }
      planningService.clearHarnessHandoff(item.projectId, item.id, item.linkedHarnessTaskId)
    }
    planningService.deleteWorkItem(workItemId)
    return undefined
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_DECISIONS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listDecisions(projectId)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_PLANNING_DECISION,
    async (_event, projectId: string, input: CreatePlanningDecisionInput) => {
      getProject(projectId)
      return planningService.createDecision(projectId, input)
    }
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PLANNING_DECISION,
    async (_event, decisionId: string, updates: UpdatePlanningDecisionInput) => {
      return planningService.updateDecision(decisionId, updates)
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_PLANNING_DECISION, async (_event, decisionId: string) => {
    planningService.deleteDecision(decisionId)
    return undefined
  })
  handleIpc(IPC_CHANNELS.GET_PLANNING_WIP_LIMITS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.getWipLimits(projectId)
  })
  handleIpc(
    IPC_CHANNELS.SET_PLANNING_WIP_LIMIT,
    async (_event, projectId: string, status: PlanningWorkItemStatus, limit: number | null) => {
      getProject(projectId)
      return planningService.setWipLimit(projectId, status, limit)
    }
  )
  handleIpc(IPC_CHANNELS.GET_PLANNING_BOARD_PRESETS, async (_event, projectId: string) => {
    getProject(projectId)
    return planningService.listBoardPresets(projectId)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_PLANNING_BOARD_PRESET,
    async (_event, projectId: string, input: CreatePlanningBoardPresetInput) => {
      getProject(projectId)
      return planningService.createBoardPreset(projectId, input)
    }
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PLANNING_BOARD_PRESET,
    async (_event, presetId: string, updates: UpdatePlanningBoardPresetInput) => {
      return planningService.updateBoardPreset(presetId, updates)
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_PLANNING_BOARD_PRESET, async (_event, presetId: string) => {
    planningService.deleteBoardPreset(presetId)
    return undefined
  })
  handleIpc(
    IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, workItemId: string) => {
      const project = getProject(projectId)
      // Queuing is not starting: work joins the queue now and every claim path
      // re-checks its dependencies before an agent is given it.
      const result = queueWorkItemForHarness(project, workItemId, {
        allowUnmetDependencies: true
      })
      notifyHarnessState(project)
      return result
    }
  )
  handleIpc(
    IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEMS,
    async (_event, projectId: string, workItemIds: string[]) => {
      const project = getProject(projectId)
      const requested = Array.isArray(workItemIds) ? [...new Set(workItemIds)] : []
      // Everything Ready is queued now, including work whose dependencies are
      // still open: the queue is the waiting room. Ordering it dependencies
      // first means the release order is already correct, and every claim path
      // re-checks eligibility, so nothing starts early.
      const ordered = planningService.orderWorkItemsForQueue(projectId, requested)
      const orderedIds = new Set(ordered.map((item) => item.id))
      const queued: PlanningHarnessHandoff[] = []
      const skipped: { workItemId: string; title: string; reason: string }[] = []
      for (const item of ordered) {
        try {
          queued.push(
            queueWorkItemForHarness(project, item.id, { allowUnmetDependencies: true })
          )
        } catch (error) {
          skipped.push({
            workItemId: item.id,
            title: item.title,
            reason: error instanceof Error ? error.message : 'Could not be queued'
          })
        }
      }
      for (const workItemId of requested) {
        if (orderedIds.has(workItemId)) continue
        try {
          const item = planningService.getWorkItem(workItemId)
          if (item.projectId !== projectId) continue
          if (item.linkedHarnessTaskId) continue
          skipped.push({
            workItemId,
            title: item.title,
            reason: 'Only Ready work can be queued for an agent'
          })
        } catch {
          // A work item that vanished between selection and queueing is not
          // worth reporting as a failure.
        }
      }
      notifyHarnessState(project)
      return { queued, skipped }
    }
  )
  handleIpc(
    IPC_CHANNELS.GET_PLANNING_AGENT_HANDOFF,
    async (_event, projectId: string, workItemId: string) => {
      const project = getProject(projectId)
      const item = planningService.getWorkItem(workItemId)
      if (item.projectId !== projectId)
        throw new Error('Planning work item belongs to another project')
      if (item.origin === 'ai-approved') {
        assertDestinationProjectOutput({
          title: item.title,
          description: item.description,
          acceptanceCriteria: item.acceptanceCriteria
        })
      }
      if (!item.linkedHarnessTaskId)
        throw new Error('Queue this work item before copying an agent handoff')
      const task = harnessService
        .getState(project)
        .taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
      if (!task || task.status === 'cancelled')
        throw new Error('The linked harness task is not available')
      if (task.status !== 'pending' || task.reservedBy || task.claimedBy)
        throw new Error('The linked task has already been assigned to an agent')
      return formatPlanningAgentHandoff(project, item, task, configStore.get().harness.port)
    }
  )
  handleIpc(
    IPC_CHANNELS.BREAK_DOWN_PLANNING_GOAL,
    async (_event, projectId: string, goalId: string) => {
      const project = getProject(projectId)
      const goal = planningService.getGoal(goalId)
      if (goal.projectId !== projectId) throw new Error('Planning goal belongs to another project')
      return await aiPlanningService.breakDownGoal(
        projectId,
        project.name,
        goal,
        planningService.listWorkItems(projectId)
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.APPROVE_AI_PLANNING_DRAFT,
    async (
      _event,
      projectId: string,
      goalId: string,
      suggestions: AIPlanningSuggestionApproval[]
    ) => {
      getProject(projectId)
      const goal = planningService.getGoal(goalId)
      if (goal.projectId !== projectId) throw new Error('Planning goal belongs to another project')
      if (!Array.isArray(suggestions) || suggestions.length === 0) {
        throw new Error('Select at least one AI suggestion')
      }
      assertDestinationProjectOutput(suggestions)
      const draft = aiPlanningService.getDraft(projectId, goalId)
      const indices = suggestions.map((suggestion) => suggestion.suggestionIndex)
      if (
        indices.length > draft.suggestions.length ||
        new Set(indices).size !== indices.length ||
        indices.some(
          (index) => !Number.isInteger(index) || index < 0 || index >= draft.suggestions.length
        )
      ) {
        throw new Error('Invalid AI planning suggestion selection')
      }
      return planningService.createAIApprovedWorkItems(
        projectId,
        suggestions.map((suggestion) => {
          return {
            title: suggestion.title,
            description: suggestion.description,
            priority: suggestion.priority,
            acceptanceCriteria: suggestion.acceptanceCriteria,
            labels: ['ai-draft']
          }
        })
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.REVIEW_AI_MILESTONE,
    async (_event, projectId: string, milestoneId: string) => {
      const project = getProject(projectId)
      const milestone = planningService
        .listMilestones(projectId)
        .find((candidate) => candidate.id === milestoneId)
      if (!milestone) throw new Error('Milestone was not found')
      const linkedItems = planningService
        .listWorkItems(projectId)
        .filter((item) => item.milestoneId === milestoneId)
        .slice(0, 100)
      const goal = milestone.goalId
        ? planningService.listGoals(projectId).find((entry) => entry.id === milestone.goalId)
        : undefined
      // Bounded, milestone-scoped evidence only: the advisory is about this
      // milestone, and a wider dump would invite comment on the whole project.
      const evidence = {
        milestone: {
          name: milestone.name,
          outcome: milestone.outcome.slice(0, 1200),
          status: milestone.status,
          targetDate: milestone.targetDate,
          successCriteria: milestone.successCriteria.slice(0, 10)
        },
        goal: goal ? { title: goal.title, outcome: goal.outcome.slice(0, 1200) } : null,
        today: new Date().toISOString().slice(0, 10),
        linkedWorkItems: linkedItems.map(
          ({ id, title, description, status, priority, acceptanceCriteria, labels, updatedAt }) => ({
            id,
            title,
            description: description.slice(0, 1200),
            status,
            priority,
            acceptanceCriteria: acceptanceCriteria.slice(0, 10),
            labels: labels.slice(0, 10),
            updatedAt
          })
        )
      }
      return await aiPlanningService.reviewMilestone(
        projectId,
        project.name,
        milestoneId,
        milestone.name,
        evidence
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.GET_AI_MILESTONE_ADVISORY,
    async (_event, projectId: string, milestoneId: string) => {
      getProject(projectId)
      return aiPlanningService.getMilestoneAdvisory(projectId, milestoneId)
    }
  )
  handleIpc(IPC_CHANNELS.GENERATE_AI_NEXT_TASKS, async (_event, projectId: string) => {
    const project = getProject(projectId)
    const windowDays = 14
    const since = Date.now() - windowDays * 24 * 60 * 60 * 1000
    const goals = planningService.listGoals(projectId).slice(0, 25)
    const milestones = planningService.listMilestones(projectId).slice(0, 25)
    const workItems = planningService
      .listWorkItems(projectId)
      .filter(
        (item) =>
          item.origin !== 'ai-approved' ||
          !containsNexusSelfManagement({
            title: item.title,
            description: item.description,
            acceptanceCriteria: item.acceptanceCriteria
          })
      )
      .slice(0, 100)
    const watchEvents = database.getRecentEvents({ projectId, since, limit: 50 })
    const gitCommits = database
      .getGitEvents(projectId, 40)
      .filter((commit) => Date.parse(commit.date) >= since)
      .slice(0, 20)
    const harnessEvents = database
      .getHarnessEvents(projectId, 80)
      .filter((event) => event.timestamp >= since)
      .slice(0, 40)
    const watchStats = database.getEventStats(projectId, windowDays * 24 * 60 * 60 * 1000)
    return await aiPlanningService.generateNextTasks(
      projectId,
      project.name,
      {
        planningGoals: goals.map(({ id, title, outcome, status }) => ({
          id,
          title,
          outcome: outcome.slice(0, 1200),
          status
        })),
        planningMilestones: milestones.map(
          ({ id, name, outcome, status, targetDate, successCriteria }) => ({
            id,
            name,
            outcome: outcome.slice(0, 1200),
            status,
            targetDate,
            successCriteria: successCriteria.slice(0, 10)
          })
        ),
        planningWorkItems: workItems.map(
          ({
            id,
            title,
            description,
            status,
            priority,
            labels,
            acceptanceCriteria,
            milestoneId,
            updatedAt
          }) => ({
            id,
            title,
            description: description.slice(0, 800),
            status,
            priority,
            labels: labels.slice(0, 10),
            acceptanceCriteria: acceptanceCriteria.slice(0, 10),
            milestoneId,
            updatedAt
          })
        ),
        recentWatchEvents: watchEvents.map(({ timestamp, type, relativePath, category }) => ({
          timestamp,
          type,
          relativePath: relativePath.slice(0, 500),
          category
        })),
        recentGitCommits: gitCommits.map(
          ({ abbreviatedHash, message, date, filesChanged, insertions, deletions }) => ({
            abbreviatedHash,
            message: message.slice(0, 500),
            date,
            filesChanged,
            insertions,
            deletions
          })
        ),
        recentHarnessEvents: harnessEvents.map((event) => ({
          timestamp: event.timestamp,
          eventType: event.event_type,
          agentTitle: event.agent_title.slice(0, 200),
          details: event.details.slice(0, 500)
        })),
        watchStats: {
          totalEvents: watchStats.totalEvents,
          eventsByCategory: watchStats.eventsByCategory,
          eventsByType: watchStats.eventsByType,
          hotFiles: watchStats.hotFiles.map(({ path, count }) => ({
            path: path.slice(0, 500),
            count
          }))
        }
      },
      {
        goals: goals.length,
        milestones: milestones.length,
        workItems: workItems.length,
        watchEvents: watchEvents.length,
        gitCommits: gitCommits.length,
        harnessEvents: harnessEvents.length,
        windowDays
      }
    )
  })
  handleIpc(
    IPC_CHANNELS.APPROVE_AI_NEXT_TASKS,
    async (_event, projectId: string, draftId: string, suggestions: AINextTaskApproval[]) => {
      getProject(projectId)
      if (!Array.isArray(suggestions) || suggestions.length === 0) {
        throw new Error('Select at least one AI next-task suggestion')
      }
      assertDestinationProjectOutput(suggestions)
      const draft = aiPlanningService.getNextTasksDraft(projectId, draftId)
      const indices = suggestions.map((suggestion) => suggestion.suggestionIndex)
      if (
        suggestions.length > 5 ||
        new Set(indices).size !== indices.length ||
        indices.some(
          (index) => !Number.isInteger(index) || index < 0 || index >= draft.suggestions.length
        )
      ) {
        throw new Error('Invalid AI next-task suggestion selection')
      }
      if (suggestions.some(({ status }) => status !== 'backlog' && status !== 'ready')) {
        throw new Error('AI next tasks must be approved to Backlog or Ready')
      }
      const approvalLabel = `ai-next:${draft.draftId}`
      const existingApproval = planningService
        .listWorkItems(projectId)
        .filter((item) => item.labels.includes(approvalLabel))
      if (existingApproval.length > 0) {
        return existingApproval
      }
      return planningService.createAIApprovedWorkItems(
        projectId,
        suggestions.map((suggestion) => ({
          title: suggestion.title,
          description: suggestion.description,
          priority: suggestion.priority,
          acceptanceCriteria: suggestion.acceptanceCriteria,
          milestoneId: suggestion.milestoneId,
          status: suggestion.status,
          labels: ['ai-next-five', approvalLabel]
        }))
      )
    }
  )
  handleIpc(IPC_CHANNELS.GENERATE_AI_PROJECT_BRIEF, async (_event, projectId: string) => {
    const project = getProject(projectId)
    const goals = planningService.listGoals(projectId)
    const milestones = planningService.listMilestones(projectId)
    const workItems = planningService.listWorkItems(projectId)
    const harness = harnessService.getState(project)
    return await aiPlanningService.generateProjectBrief(projectId, project.name, {
      goals: goals.slice(0, 25).map(({ title, outcome, status }) => ({
        title,
        outcome,
        status
      })),
      milestones: milestones.slice(0, 25).map(({ name, outcome, status, targetDate }) => ({
        name,
        outcome,
        status,
        targetDate
      })),
      workItems: workItems.slice(0, 100).map(({ title, status, priority, targetDate }) => ({
        title,
        status,
        priority,
        targetDate
      })),
      execution: {
        activeSessions: harness.activeSessions.length,
        workspacesAwaitingReview: harness.reviewSessions.length,
        pendingTasks: harness.taskQueue.filter((task) => task.status === 'pending').length,
        unansweredQuestions: harness.questions.filter((question) => question.status === 'pending')
          .length,
        workspaceCapacity: harness.workspaceCapacity
      }
    })
  })
  handleIpc(IPC_CHANNELS.GET_AI_PROJECT_BRIEF, async (_event, projectId: string) => {
    getProject(projectId)
    return aiPlanningService.getProjectBrief(projectId)
  })
  handleIpc(
    IPC_CHANNELS.REVIEW_AI_PROJECT_BRIEF_ACTION,
    async (
      _event,
      projectId: string,
      actionId: string,
      reviewStatus: 'approved' | 'rejected',
      reviewNotes: string
    ) => {
      getProject(projectId)
      if (reviewStatus !== 'approved' && reviewStatus !== 'rejected')
        throw new Error('Invalid review status')
      return aiPlanningService.updateProjectBriefActionReview(
        projectId,
        actionId,
        reviewStatus,
        reviewNotes
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.REGENERATE_AI_PROJECT_BRIEF_ACTION,
    async (_event, projectId: string, actionId: string, reviewNotes: string) => {
      const project = getProject(projectId)
      return await aiPlanningService.regenerateProjectBriefAction(
        projectId,
        project.name,
        actionId,
        reviewNotes
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.RECORD_AI_PROJECT_BRIEF_ACTION_CREATION,
    async (
      _event,
      projectId: string,
      actionId: string,
      type: 'goal' | 'milestone' | 'work-item',
      recordId: string
    ) => {
      getProject(projectId)
      const recordProjectId =
        type === 'goal'
          ? planningService.getGoal(recordId).projectId
          : type === 'milestone'
            ? planningService.listMilestones(projectId).find((item) => item.id === recordId)
                ?.projectId
            : planningService.getWorkItem(recordId).projectId
      if (recordProjectId !== projectId) throw new Error('Created planning record was not found')
      return aiPlanningService.recordProjectBriefActionCreation(projectId, actionId, type, recordId)
    }
  )
  handleIpc(
    IPC_CHANNELS.UNDO_AI_PROJECT_BRIEF_ACTION_CREATION,
    async (_event, projectId: string, actionId: string) => {
      const project = getProject(projectId)
      const brief = aiPlanningService.getProjectBrief(projectId)
      const action = brief?.nextActions.find((candidate) => candidate.id === actionId)
      if (!action?.creation) throw new Error('This recommendation has not been created')
      const { type, recordId } = action.creation
      if (type === 'goal') {
        if (planningService.getGoal(recordId).projectId !== projectId)
          throw new Error('Created goal was not found')
        planningService.deleteGoal(recordId)
      } else if (type === 'milestone') {
        const milestone = planningService
          .listMilestones(projectId)
          .find((candidate) => candidate.id === recordId)
        if (!milestone) throw new Error('Created milestone was not found')
        planningService.deleteMilestone(recordId)
      } else {
        const item = planningService.getWorkItem(recordId)
        if (item.projectId !== projectId) throw new Error('Created task was not found')
        if (item.linkedHarnessTaskId) {
          const linkedTask = harnessService
            .getState(project)
            .taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
          if (linkedTask && linkedTask.status !== 'cancelled') {
            harnessService.cancelTask(project, linkedTask.id, item.id)
            notifyHarnessState(project)
          }
          planningService.clearHarnessHandoff(projectId, item.id, item.linkedHarnessTaskId)
        }
        planningService.deleteWorkItem(recordId)
      }
      return aiPlanningService.clearProjectBriefActionCreation(projectId, actionId)
    }
  )
}
