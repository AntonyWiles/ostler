import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { HarnessTask, PlanningPriority } from '@shared/nexus-api'
import { buildHarnessBaseUrl, isHarnessPort } from '../lib/harness-url'
import { useProjectDetailData } from '../hooks/useProjectDetailData'
import { useProjectPlanningTasks } from '../hooks/useProjectPlanningTasks'
import { AgentTaskMenuState, CodeWorkspaceRoot, ProjectDetailTab } from './project-detail/types'
import { ProjectDetailTabsNav } from './project-detail/ProjectDetailTabsNav'
import { OverviewPanel, OverviewRightColumn } from './project-detail/OverviewPanel'
import { CodePanel } from './project-detail/CodePanel'
import { KnowledgePanel } from './project-detail/KnowledgePanel'
import { AgentConversationsPanel } from './project-detail/AgentConversationsPanel'
import { InsightsPanel } from './project-detail/InsightsPanel'
import { ActivityPanel } from './project-detail/ActivityPanel'
import { AgentsPanel } from './project-detail/agents/AgentsPanel'
import { AINextTasksModal } from './project-detail/agents/AINextTasksModal'
import { ProjectTaskEditorModal } from './project-detail/agents/ProjectTaskEditorModal'
import { AgentTaskMenu } from './project-detail/agents/AgentTaskMenu'
import { AgentReportModal } from './project-detail/agents/AgentReportModal'
import './ProjectDetailView.css'

export function ProjectDetailView() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const {
    refreshProjects,
    projectsLoading,
    project,
    setProject,
    gitState,
    recentCommits,
    harnessState,
    setHarnessState,
    harnessReport,
    workspaceComparison,
    workspaceComparisonBusy,
    refreshWorkspaceComparison,
    importHumanCheckoutIntoControl,
    harnessPort,
    setHarnessPort,
    activities,
    improvementReview,
    setImprovementReview,
    planningMilestones,
    planningWorkItems,
    setPlanningWorkItems,
    projectBrief,
    setProjectBrief,
    knowledge,
    setKnowledge,
    knowledgeIgnores,
    setKnowledgeIgnores,
    agentConversations,
    setAgentConversations,
    harnessError,
    setHarnessError,
    annotationDrafts,
    setAnnotationDrafts,
    conversationReportPromptDraft,
    setConversationReportPromptDraft,
    conversationReportPromptDirtyRef,
    planningLoadEpoch,
    loadProjectData
  } = useProjectDetailData(id)

  const reviewSessions = harnessState?.reviewSessions ?? []
  const workspaceCapacity = harnessState?.workspaceCapacity ?? { used: 0, maximum: 4 }
  const workspaceSlotsFull = workspaceCapacity.used >= workspaceCapacity.maximum

  const {
    planningTaskBusy,
    setPlanningTaskBusy,
    planningTaskError,
    setPlanningTaskError,
    planningTaskNotice,
    setPlanningTaskNotice,
    selectedPlanningTask,
    planningTaskEditTitle,
    setPlanningTaskEditTitle,
    planningTaskEditDescription,
    setPlanningTaskEditDescription,
    planningTaskEditStatus,
    setPlanningTaskEditStatus,
    planningTaskEditPriority,
    setPlanningTaskEditPriority,
    planningTaskEditMilestoneId,
    setPlanningTaskEditMilestoneId,
    planningTaskEditCriteria,
    setPlanningTaskEditCriteria,
    planningTaskEditAutoQueue,
    setPlanningTaskEditAutoQueue,
    nextTasksDraft,
    setNextTasksDraft,
    nextTaskReviews,
    setNextTaskReviews,
    nextTasksBusy,
    setNextTasksBusy,
    nextTasksError,
    setNextTasksError,
    openPlanningTask,
    closePlanningTask,
    savePlanningTask,
    updatePlanningTask,
    queuePlanningTask,
    copyPlanningTaskHandoff,
    deletePlanningTask,
    projectedPlanningTaskStatus,
    canDeletePlanningTask,
    hasAvailableHandoff,
    updateNextTaskReview,
    closeNextTasksDraft,
    generateNextTasks,
    approveNextTasks
  } = useProjectPlanningTasks({
    id,
    project,
    planningWorkItems,
    setPlanningWorkItems,
    harnessState,
    setHarnessState,
    reviewSessions,
    loadProjectData
  })

  const [harnessBusy, setHarnessBusy] = useState(false)
  const [startedSessionPrompt, setStartedSessionPrompt] = useState<string | null>(null)
  const [codeWorkspaceRoot, setCodeWorkspaceRoot] = useState<CodeWorkspaceRoot | null>(null)
  const [knowledgeBusy, setKnowledgeBusy] = useState(false)
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null)
  const [agentTaskMenu, setAgentTaskMenu] = useState<AgentTaskMenuState>(null)
  const [viewingAgentReportTask, setViewingAgentReportTask] = useState<HarnessTask | null>(null)

  const activeTab = useMemo<ProjectDetailTab>(() => {
    const requested = searchParams.get('tab')
    if (
      requested === 'overview' ||
      requested === 'code' ||
      requested === 'knowledge' ||
      requested === 'conversations' ||
      requested === 'insights' ||
      requested === 'activity'
    ) {
      return requested
    }
    if (requested === null) {
      // No tab in the URL yet (just arrived from the sidebar) -- open on
      // whichever tab was last used for this project instead of always
      // defaulting to Agents.
      try {
        const remembered = id && localStorage.getItem(`nexus.lastTab.${id}`)
        if (
          remembered === 'overview' ||
          remembered === 'code' ||
          remembered === 'knowledge' ||
          remembered === 'conversations' ||
          remembered === 'insights' ||
          remembered === 'activity'
        ) {
          return remembered
        }
      } catch {
        // localStorage unavailable -- fall through to the default below
      }
    }
    return 'agents'
  }, [searchParams, id])

  const selectTab = (tab: ProjectDetailTab) => {
    try {
      if (id) localStorage.setItem(`nexus.lastTab.${id}`, tab)
    } catch {
      // ignore -- remembering the tab is a convenience, not required
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (tab === 'agents') next.delete('tab')
      else next.set('tab', tab)
      return next
    })
  }

  useEffect(() => {
    if (!agentTaskMenu) return
    const close = () => setAgentTaskMenu(null)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', escape)
    }
  }, [agentTaskMenu])

  const codeWorkspaceRoots = useMemo<CodeWorkspaceRoot[]>(() => {
    const roots: CodeWorkspaceRoot[] = []
    if (workspaceComparison?.controlPath) {
      roots.push({
        label: 'Nexus private control (default)',
        path: workspaceComparison.controlPath
      })
    }
    for (const session of harnessState?.activeSessions ?? []) {
      if (session.workspace?.worktreePath) {
        roots.push({
          label: `Agent: ${session.title} (${session.workspace.slotId})`,
          path: session.workspace.worktreePath
        })
      }
    }
    for (const session of reviewSessions) {
      if (session.workspace?.worktreePath) {
        roots.push({
          label: `Agent: ${session.title} (${session.workspace.slotId} · review)`,
          path: session.workspace.worktreePath
        })
      }
    }
    if (project?.path) {
      roots.push({
        label: `Human checkout: ${project.name}`,
        path: project.path
      })
    }
    return roots
  }, [harnessState?.activeSessions, project, reviewSessions, workspaceComparison?.controlPath])

  const openCodeWorkspace = useCallback((root: CodeWorkspaceRoot) => {
    setCodeWorkspaceRoot(root)
    selectTab('code')
  }, [])

  const runHarnessAction = async (
    action: () => Promise<{ ok: boolean; error?: string }>
  ): Promise<boolean> => {
    if (!id) return false
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setHarnessError(result.error || 'Harness action failed')
        return false
      }
      await loadProjectData()
      return true
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Harness action failed')
      return false
    } finally {
      setHarnessBusy(false)
    }
  }

  const buildSessionPrompt = (
    port: number,
    session: {
      id: string
      token: string
      workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
    },
    task: { title: string; details: string | null }
  ): string =>
    (session.workspace
      ? ''
      : 'This project is not a Git repo, so there is no isolated workspace - use the Code tab, working directly in the project.\n\n') +
    `Base URL: ${buildHarnessBaseUrl(port, id!)}\n` +
    `\nAuthorization header:\nBearer ${session.token}\n\n` +
    `You are session ${session.id}. Your assigned task is reserved for you:\n` +
    `Task: ${task.title}\n` +
    (task.details ? `Details: ${task.details}\n` : '') +
    `\nFIRST ACTION — REQUIRED BEFORE STARTING WORK:\n` +
    `Run this command now:\n` +
    `curl.exe -fsS -H "Authorization: Bearer ${session.token}" "${buildHarnessBaseUrl(port, id!)}/help"\n\n` +
    `Do not inspect files or begin the task until that request succeeds. The successful request claims your reserved task and returns the harness API contract. If it fails, stop and report the connection error instead of working outside Nexus.\n\n` +
    `This session already exists. Never call POST /session/start, and do not create or claim a task yourself.\n` +
    `Work only on the assigned task. REQUIRED HANDOFF DOCUMENTATION: before reporting completion, update the appropriate project documentation with what you changed, verification performed, issues or risks found, work that remains incomplete, and clear instructions or context for the next agent. Commit that documentation with your work. Then report completion through the documented session update route. If you need a human decision, use the documented question route.\n\n` +
    (session.workspace
      ? `You are already in the isolated working directory. Your executable baseline is ${session.workspace.baseBranch} at ${session.workspace.baseCommit}. Do all work here, not in the human project checkout; human-only Git activity may be newer but is unavailable to you until Nexus explicitly imports it.`
      : `Work in the project directory directly.`)

  const resumeSessionPrompt = async (
    session: {
      id: string
      token: string
      workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
    },
    task: { title: string; details: string | null }
  ) => {
    setHarnessError(null)
    const configResult = await window.nexusAPI.getConfig()
    if (!configResult.ok) {
      setHarnessError(`Failed to read harness settings: ${configResult.error}`)
      return
    }
    const port = configResult.value.harness.port
    if (!isHarnessPort(port)) {
      setHarnessError('Harness API has an invalid port. Set a port from 1 to 65535 in Settings.')
      return
    }
    setHarnessPort(port)
    setStartedSessionPrompt(buildSessionPrompt(port, session, task))
  }

  const startSandboxedSession = async () => {
    setHarnessBusy(true)
    setHarnessError(null)
    setStartedSessionPrompt(null)
    try {
      const configResult = await window.nexusAPI.getConfig()
      if (!configResult.ok) {
        setHarnessError(`Failed to read harness settings: ${configResult.error}`)
        return
      }
      const port = configResult.value.harness.port
      if (!configResult.value.harness.enabled) {
        setHarnessError('Harness API is disabled. Enable it in Settings before starting an agent.')
        return
      }
      if (!isHarnessPort(port)) {
        setHarnessError('Harness API has an invalid port. Set a port from 1 to 65535 in Settings.')
        return
      }
      setHarnessPort(port)

      const task = harnessState?.taskQueue.find(
        (item) => item.status === 'pending' && !item.reservedBy
      )
      if (!task) {
        setHarnessError(
          'Add a pending task before starting an agent. Nexus will not launch an idle agent.'
        )
        return
      }
      const startResult = await window.nexusAPI.startHarnessTaskSession(id!, task.id)
      if (!startResult.ok) {
        setHarnessError(startResult.error)
        return
      }
      const session = startResult.value
      if (session.workspace) {
        setCodeWorkspaceRoot({
          label: `${session.title} (${session.workspace.slotId})`,
          path: session.workspace.worktreePath
        })
      }
      setStartedSessionPrompt(buildSessionPrompt(port, session, task))
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to start sandboxed session')
    } finally {
      setHarnessBusy(false)
    }
  }

  /**
   * Manual trigger (H1): runs a queued task with a Nexus-managed opencode
   * process instead of the external "copy token + paste into your own CLI"
   * flow. Additive alongside startSandboxedSession, never a replacement -
   * no starter prompt to copy, since there's no external tool to paste it
   * into.
   */
  const startEmbeddedSession = async (taskId: string) => {
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.startHarnessEmbeddedSession(id!, taskId)
      if (!result.ok) {
        setHarnessError(result.error)
        return
      }
      if (result.value.workspace) {
        setCodeWorkspaceRoot({
          label: `${result.value.title} (${result.value.workspace.slotId})`,
          path: result.value.workspace.worktreePath
        })
      }
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to start embedded session')
    } finally {
      setHarnessBusy(false)
    }
  }

  const nudgeHarnessTask = async (taskId: string, direction: -1 | 1) => {
    const runnable =
      harnessState?.taskQueue.filter((task) => task.status === 'pending' && !task.reservedBy) ?? []
    const index = runnable.findIndex((task) => task.id === taskId)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= runnable.length) return
    const orderedTaskIds = runnable.map((task) => task.id)
    ;[orderedTaskIds[index], orderedTaskIds[targetIndex]] = [
      orderedTaskIds[targetIndex],
      orderedTaskIds[index]
    ]
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.reorderHarnessTasks(id!, orderedTaskIds)
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to reorder queue')
    } finally {
      setHarnessBusy(false)
    }
  }

  const toggleHarnessTaskAutoContinue = async (task: HarnessTask) => {
    if (!id) return
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.setHarnessTaskAutoContinue(
        id,
        task.id,
        !task.autoContinue
      )
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to update auto-continue')
    } finally {
      setHarnessBusy(false)
    }
  }

  const changeHarnessTaskPriority = async (task: HarnessTask, priority: PlanningPriority) => {
    if (!id) return
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.setHarnessTaskPriority(id, task.id, priority)
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to update task priority')
    } finally {
      setHarnessBusy(false)
    }
  }

  const cancelHarnessTask = async (task: HarnessTask) => {
    if (!id) return
    if (
      !confirm(
        `Cancel "${task.title}"?\n\nThe execution record stays in history. Linked project work returns to Ready and can be queued again later.`
      )
    )
      return
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.cancelHarnessTask(id, task.id)
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to cancel task')
    } finally {
      setHarnessBusy(false)
    }
  }

  if (projectsLoading) {
    return <div className="nexus-project-detail-loading">Loading project...</div>
  }

  if (!project) {
    return (
      <div className="nexus-project-detail-not-found">
        <h2>Project Not Found</h2>
        <p>The requested project does not exist or has been removed.</p>
        <button className="nexus-project-detail-btn-secondary" onClick={() => navigate('/')}>
          Back to Dashboard
        </button>
      </div>
    )
  }

  return (
    <div className="nexus-project-detail">
      <ProjectDetailTabsNav
        activeTab={activeTab}
        selectTab={selectTab}
        knowledge={knowledge}
        agentConversations={agentConversations}
        improvementReview={improvementReview}
        activities={activities}
      />

      <div className={`nexus-project-detail-grid nexus-project-detail-grid--${activeTab}`}>
        {activeTab === 'overview' && (
          <>
            <div className="nexus-project-detail-column">
              <OverviewPanel
                id={id!}
                projectBrief={projectBrief}
                setProjectBrief={setProjectBrief}
                gitState={gitState}
                recentCommits={recentCommits}
                knowledgeBusy={knowledgeBusy}
                setKnowledgeBusy={setKnowledgeBusy}
                setKnowledgeError={setKnowledgeError}
              />
            </div>
            <div className="nexus-project-detail-column">
              <OverviewRightColumn project={project} refreshProjects={refreshProjects} />
            </div>
          </>
        )}

        {activeTab === 'agents' && (
          <div className="nexus-project-detail-column">
            <AgentsPanel
              id={id!}
              project={project}
              setProject={setProject}
              refreshProjects={refreshProjects}
              planningWorkItems={planningWorkItems}
              setPlanningWorkItems={setPlanningWorkItems}
              planningMilestones={planningMilestones}
              harnessState={harnessState}
              setHarnessState={setHarnessState}
              harnessReport={harnessReport}
              workspaceComparison={workspaceComparison}
              workspaceComparisonBusy={workspaceComparisonBusy}
              refreshWorkspaceComparison={refreshWorkspaceComparison}
              importHumanCheckoutIntoControl={importHumanCheckoutIntoControl}
              openCodeWorkspace={openCodeWorkspace}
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
            />
          </div>
        )}

        {activeTab === 'code' && (
          <div className="nexus-project-detail-column">
            <CodePanel
              projectId={id!}
              roots={codeWorkspaceRoots}
              selectedRoot={codeWorkspaceRoot}
              onSelectRoot={setCodeWorkspaceRoot}
            />
          </div>
        )}

        {activeTab === 'knowledge' && (
          <div className="nexus-project-detail-column">
            <KnowledgePanel
              id={id!}
              knowledge={knowledge}
              setKnowledge={setKnowledge}
              knowledgeIgnores={knowledgeIgnores}
              setKnowledgeIgnores={setKnowledgeIgnores}
              knowledgeBusy={knowledgeBusy}
              setKnowledgeBusy={setKnowledgeBusy}
              knowledgeError={knowledgeError}
              setKnowledgeError={setKnowledgeError}
            />
          </div>
        )}

        {activeTab === 'conversations' && (
          <div className="nexus-project-detail-column">
            <AgentConversationsPanel
              id={id!}
              project={project}
              agentConversations={agentConversations}
              setAgentConversations={setAgentConversations}
              conversationReportPromptDraft={conversationReportPromptDraft}
              setConversationReportPromptDraft={setConversationReportPromptDraft}
              conversationReportPromptDirtyRef={conversationReportPromptDirtyRef}
            />
          </div>
        )}

        {activeTab === 'insights' && (
          <div className="nexus-project-detail-column">
            <InsightsPanel
              project={project}
              improvementReview={improvementReview}
              setImprovementReview={setImprovementReview}
              annotationDrafts={annotationDrafts}
              setAnnotationDrafts={setAnnotationDrafts}
              loadProjectData={loadProjectData}
            />
          </div>
        )}

        {activeTab === 'activity' && (
          <>
            <ActivityPanel project={project} activities={activities} />
          </>
        )}
      </div>

      {selectedPlanningTask && (
        <ProjectTaskEditorModal
          selectedPlanningTask={selectedPlanningTask}
          planningTaskBusy={planningTaskBusy}
          planningTaskEditTitle={planningTaskEditTitle}
          setPlanningTaskEditTitle={setPlanningTaskEditTitle}
          planningTaskEditDescription={planningTaskEditDescription}
          setPlanningTaskEditDescription={setPlanningTaskEditDescription}
          planningTaskEditStatus={planningTaskEditStatus}
          setPlanningTaskEditStatus={setPlanningTaskEditStatus}
          planningTaskEditPriority={planningTaskEditPriority}
          setPlanningTaskEditPriority={setPlanningTaskEditPriority}
          planningTaskEditMilestoneId={planningTaskEditMilestoneId}
          setPlanningTaskEditMilestoneId={setPlanningTaskEditMilestoneId}
          planningTaskEditCriteria={planningTaskEditCriteria}
          setPlanningTaskEditCriteria={setPlanningTaskEditCriteria}
          planningTaskEditAutoQueue={planningTaskEditAutoQueue}
          setPlanningTaskEditAutoQueue={setPlanningTaskEditAutoQueue}
          planningMilestones={planningMilestones}
          onClose={closePlanningTask}
          onSave={() => void savePlanningTask()}
        />
      )}

      {nextTasksDraft && (
        <AINextTasksModal
          nextTasksDraft={nextTasksDraft}
          nextTaskReviews={nextTaskReviews}
          nextTasksBusy={nextTasksBusy}
          nextTasksError={nextTasksError}
          planningMilestones={planningMilestones}
          updateNextTaskReview={updateNextTaskReview}
          closeNextTasksDraft={closeNextTasksDraft}
          generateNextTasks={() => void generateNextTasks()}
          approveNextTasks={() => void approveNextTasks()}
          setNextTaskReviews={setNextTaskReviews}
        />
      )}

      {agentTaskMenu && (
        <AgentTaskMenu
          id={id!}
          agentTaskMenu={agentTaskMenu}
          setAgentTaskMenu={setAgentTaskMenu}
          planningWorkItems={planningWorkItems}
          harnessState={harnessState}
          reviewSessions={reviewSessions}
          runnableHarnessTasks={
            harnessState?.taskQueue.filter(
              (task) => task.status === 'pending' && !task.reservedBy
            ) ?? []
          }
          workspaceSlotsFull={workspaceSlotsFull}
          planningTaskBusy={planningTaskBusy}
          projectedPlanningTaskStatus={projectedPlanningTaskStatus}
          canDeletePlanningTask={canDeletePlanningTask}
          onViewReport={setViewingAgentReportTask}
          openPlanningTask={openPlanningTask}
          updatePlanningTask={updatePlanningTask}
          queuePlanningTask={queuePlanningTask}
          copyPlanningTaskHandoff={copyPlanningTaskHandoff}
          deletePlanningTask={deletePlanningTask}
          resumeSessionPrompt={resumeSessionPrompt}
          startSandboxedSession={startSandboxedSession}
          startEmbeddedSession={startEmbeddedSession}
          nudgeHarnessTask={nudgeHarnessTask}
          toggleHarnessTaskAutoContinue={toggleHarnessTaskAutoContinue}
          changeHarnessTaskPriority={changeHarnessTaskPriority}
          cancelHarnessTask={cancelHarnessTask}
          runHarnessAction={runHarnessAction}
        />
      )}

      {viewingAgentReportTask && (
        <AgentReportModal
          task={viewingAgentReportTask}
          onClose={() => setViewingAgentReportTask(null)}
        />
      )}
    </div>
  )
}
