import { useState, useEffect, useCallback, useRef } from 'react'
import {
  WatchedProject,
  GitProjectState,
  HarnessReport,
  HarnessProjectState,
  NexusWorkspaceComparison,
  ImprovementReview,
  WatchEvent,
  GitCommit,
  PlanningMilestone,
  PlanningWorkItem,
  AIProjectBrief,
  AgentConversationState,
  ProjectKnowledgeState,
  ProjectKnowledgeIgnore,
  DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
} from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'

export function useProjectDetailData(id: string | undefined) {
  const { projects, refreshProjects, loading: projectsLoading } = useNexus()

  const [project, setProject] = useState<WatchedProject | null>(null)
  const [gitState, setGitState] = useState<GitProjectState | null>(null)
  const [recentCommits, setRecentCommits] = useState<GitCommit[]>([])
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null)
  const [harnessReport, setHarnessReport] = useState<HarnessReport | null>(null)
  const [workspaceComparison, setWorkspaceComparison] = useState<NexusWorkspaceComparison | null>(
    null
  )
  const [workspaceComparisonBusy, setWorkspaceComparisonBusy] = useState(false)
  const [harnessPort, setHarnessPort] = useState<number | null>(null)
  const [activities, setActivities] = useState<WatchEvent[]>([])
  const [improvementReview, setImprovementReview] = useState<ImprovementReview | null>(null)
  const [planningMilestones, setPlanningMilestones] = useState<PlanningMilestone[]>([])
  const [planningWorkItems, setPlanningWorkItems] = useState<PlanningWorkItem[]>([])
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)
  const [knowledge, setKnowledge] = useState<ProjectKnowledgeState | null>(null)
  const [knowledgeIgnores, setKnowledgeIgnores] = useState<ProjectKnowledgeIgnore[]>([])
  const [agentConversations, setAgentConversations] = useState<AgentConversationState | null>(null)
  const [harnessError, setHarnessError] = useState<string | null>(null)
  const [annotationDrafts, setAnnotationDrafts] = useState<Record<string, string>>({})
  const [conversationReportPromptDraft, setConversationReportPromptDraft] = useState(
    DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
  )

  const planningLoadEpoch = useRef(0)
  const conversationReportPromptDirtyRef = useRef(false)

  const loadProjectData = useCallback(async () => {
    if (!id) return
    const loadEpoch = ++planningLoadEpoch.current
    const found = projects.find((p) => p.id === id)
    if (found) {
      setProject(found)
    }

    try {
      const gitRes = await window.nexusAPI.getGitState(id)
      if (gitRes.ok) {
        setGitState(gitRes.value)
        setRecentCommits(gitRes.value.recentCommits || [])
      }

      const harnessRes = await window.nexusAPI.getHarnessState(id)
      if (harnessRes.ok) {
        setHarnessState(harnessRes.value)
      }

      const reportRes = await window.nexusAPI.getHarnessReport(id)
      if (reportRes.ok) {
        setHarnessReport(reportRes.value)
      }

      const eventsRes = await window.nexusAPI.getRecentEvents({ projectId: id, limit: 50 })
      if (eventsRes.ok) {
        setActivities(eventsRes.value)
      }

      const improvementRes = await window.nexusAPI.getImprovementReview(id)
      if (improvementRes.ok) {
        setImprovementReview(improvementRes.value)
        setAnnotationDrafts(
          Object.fromEntries(
            (improvementRes.value?.suggestions || []).map((suggestion) => [
              suggestion.id,
              suggestion.annotation
            ])
          )
        )
      }

      const [milestonesRes, workItemsRes] = await Promise.all([
        window.nexusAPI.getPlanningMilestones(id),
        window.nexusAPI.getPlanningWorkItems(id)
      ])
      if (milestonesRes.ok) setPlanningMilestones(milestonesRes.value)
      // A queue action updates this list optimistically. Do not let an older
      // background poll overwrite that linked state after the action succeeds.
      if (workItemsRes.ok && loadEpoch === planningLoadEpoch.current) {
        setPlanningWorkItems(workItemsRes.value)
      }

      if (
        typeof window.nexusAPI.getAIProjectBrief === 'function' &&
        typeof window.nexusAPI.getProjectKnowledge === 'function'
      ) {
        const [briefRes, knowledgeRes, ignoresRes] = await Promise.all([
          window.nexusAPI.getAIProjectBrief(id),
          window.nexusAPI.getProjectKnowledge(id),
          typeof window.nexusAPI.getProjectKnowledgeIgnores === 'function'
            ? window.nexusAPI.getProjectKnowledgeIgnores(id)
            : Promise.resolve({ ok: true as const, value: [] })
        ])
        if (briefRes.ok) setProjectBrief(briefRes.value)
        if (knowledgeRes.ok) setKnowledge(knowledgeRes.value)
        if (ignoresRes.ok) setKnowledgeIgnores(ignoresRes.value)
      }
      if (typeof window.nexusAPI.getAgentConversations === 'function') {
        const conversationsRes = await window.nexusAPI.getAgentConversations(id)
        if (conversationsRes.ok) setAgentConversations(conversationsRes.value)
      }

      const configRes = await window.nexusAPI.getConfig()
      if (configRes.ok) {
        setHarnessPort(configRes.value.harness.port)
        if (!conversationReportPromptDirtyRef.current) {
          setConversationReportPromptDraft(
            configRes.value.ai.agentConversationReportPrompt ||
              DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
          )
        }
      }
    } catch (e) {
      console.error('Failed to load project details', e)
    }
  }, [id, projects])

  useEffect(() => {
    if (id) {
      loadProjectData()
      const interval = setInterval(loadProjectData, 15000)
      return () => clearInterval(interval)
    }
  }, [id, loadProjectData])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId !== id || update.field !== 'harness') return
        setHarnessState(update.data as HarnessProjectState)
      }),
    [id]
  )

  const refreshWorkspaceComparison = async () => {
    if (!id) return
    setWorkspaceComparisonBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.getHarnessWorkspaceComparison(id)
      if (!result.ok) {
        setHarnessError(result.error)
        return
      }
      setWorkspaceComparison(result.value)
    } finally {
      setWorkspaceComparisonBusy(false)
    }
  }

  const importHumanCheckoutIntoControl = async () => {
    if (!id) return
    const canNormalizeLegacyImport =
      workspaceComparison?.relationship === 'ahead' &&
      workspaceComparison.ahead === 1 &&
      workspaceComparison.behind === 0 &&
      workspaceComparison.changedFiles === 0 &&
      workspaceComparison.humanRelationship === 'control-ahead'
    if (
      !confirm(
        canNormalizeLegacyImport
          ? 'Align Nexus private control with your latest commit?\n\nThis removes only the redundant, content-identical import merge from Nexus control. It never touches your checkout.'
          : 'Import committed work from your human checkout into Nexus private control?\n\nThis reads only committed changes, never touches your checkout, and may stop if Nexus control has a merge conflict.'
      )
    )
      return
    setWorkspaceComparisonBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.importHarnessHumanCheckout(id)
      if (!result.ok) {
        setHarnessError(result.error)
        return
      }
      setWorkspaceComparison(result.value)
    } finally {
      setWorkspaceComparisonBusy(false)
    }
  }

  return {
    projects,
    refreshProjects,
    projectsLoading,
    project,
    setProject,
    gitState,
    setGitState,
    recentCommits,
    setRecentCommits,
    harnessState,
    setHarnessState,
    harnessReport,
    setHarnessReport,
    workspaceComparison,
    setWorkspaceComparison,
    workspaceComparisonBusy,
    setWorkspaceComparisonBusy,
    harnessPort,
    setHarnessPort,
    activities,
    setActivities,
    improvementReview,
    setImprovementReview,
    planningMilestones,
    setPlanningMilestones,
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
    loadProjectData,
    refreshWorkspaceComparison,
    importHumanCheckoutIntoControl
  }
}
