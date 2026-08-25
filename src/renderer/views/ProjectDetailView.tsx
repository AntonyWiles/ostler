import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { format, formatDistanceToNow } from 'date-fns'
import {
  AINextTasksDraft,
  WatchedProject,
  GitProjectState,
  HarnessReport,
  HarnessProjectState,
  HarnessSession,
  HarnessSessionDiff,
  NexusWorkspaceComparison,
  HarnessTask,
  ImprovementReview,
  WatchEvent,
  GitCommit,
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  AIProjectBrief,
  AgentConversationImportResult,
  AgentConversationState,
  ProjectKnowledgeDocument,
  ProjectKnowledgeIgnore,
  ProjectKnowledgeState,
  normalizeHarnessCommitRules,
  DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
} from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import { ProjectNotesChat } from '../components/ProjectNotesChat'
import { CodeWorkspace } from '../components/CodeWorkspace'
import { buildHarnessBaseUrl, isHarnessPort } from '../lib/harness-url'
import './ProjectDetailView.css'

const PROJECT_TASK_STATUSES: { value: PlanningWorkItemStatus; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'ready', label: 'Ready' },
  { value: 'active', label: 'Active' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'review', label: 'Review' },
  { value: 'done', label: 'Done' }
]

type HarnessTaskStage = 'queued' | 'starting' | 'claimed' | 'complete' | 'cancelled'

const HARNESS_TASK_FILTERS: { value: HarnessTaskStage | 'all'; label: string }[] = [
  { value: 'all', label: 'Open' },
  { value: 'queued', label: 'Queued' },
  { value: 'starting', label: 'Starting' },
  { value: 'claimed', label: 'In progress' },
  { value: 'complete', label: 'Complete' },
  { value: 'cancelled', label: 'Cancelled' }
]

interface NextTaskReviewItem {
  suggestionIndex: number
  included: boolean
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string
  milestoneId: string
  status: 'backlog' | 'ready'
}

function getHarnessTaskStage(task: HarnessTask): HarnessTaskStage {
  if (task.status === 'cancelled') return 'cancelled'
  if (task.status === 'complete') return 'complete'
  if (task.status === 'claimed') return 'claimed'
  return task.reservedBy ? 'starting' : 'queued'
}

export function ProjectDetailView() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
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
  const [selectedKnowledgeId, setSelectedKnowledgeId] = useState<string | null>(null)
  const [knowledgeBusy, setKnowledgeBusy] = useState(false)
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null)
  const [knowledgeFeedback, setKnowledgeFeedback] = useState('')
  const [knowledgeIgnores, setKnowledgeIgnores] = useState<ProjectKnowledgeIgnore[]>([])
  const [ignoreKnowledgeTarget, setIgnoreKnowledgeTarget] =
    useState<ProjectKnowledgeDocument | null>(null)
  const [showClearKnowledgeConfirm, setShowClearKnowledgeConfirm] = useState(false)
  const [agentConversations, setAgentConversations] = useState<AgentConversationState | null>(null)
  const [agentConversationBusy, setAgentConversationBusy] = useState(false)
  const [agentConversationError, setAgentConversationError] = useState<string | null>(null)
  const [agentConversationNotice, setAgentConversationNotice] = useState<string | null>(null)
  const [agentConversationImportResult, setAgentConversationImportResult] =
    useState<AgentConversationImportResult | null>(null)
  const [selectedAgentConversationId, setSelectedAgentConversationId] = useState<string | null>(
    null
  )
  const [selectedConversationReportId, setSelectedConversationReportId] = useState<string | null>(
    null
  )
  const [conversationReportContextMenu, setConversationReportContextMenu] = useState<{
    reportId: string
    x: number
    y: number
  } | null>(null)
  const conversationReportAnnotationInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [conversationReportAnnotationDrafts, setConversationReportAnnotationDrafts] = useState<
    Record<string, string>
  >({})
  const [conversationReportAnnotationBusy, setConversationReportAnnotationBusy] = useState<
    string | null
  >(null)
  const [conversationReportPromptDraft, setConversationReportPromptDraft] = useState(
    DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
  )
  const [conversationReportPromptDirty, setConversationReportPromptDirty] = useState(false)
  const [conversationReportPromptSaving, setConversationReportPromptSaving] = useState(false)
  const conversationReportPromptDirtyRef = useRef(false)
  const [conversationReportPromptNotice, setConversationReportPromptNotice] = useState<
    string | null
  >(null)

  const [notes, setNotes] = useState('')
  const [isEditingNotes, setIsEditingNotes] = useState(false)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDetails, setTaskDetails] = useState('')
  const [taskPriority, setTaskPriority] = useState<PlanningPriority>('medium')
  const [harnessTaskQuery, setHarnessTaskQuery] = useState('')
  const [harnessTaskFilter, setHarnessTaskFilter] = useState<HarnessTaskStage | 'all'>('all')
  const [harnessTaskPriorityFilter, setHarnessTaskPriorityFilter] = useState<
    PlanningPriority | 'all'
  >('all')
  const [draggedHarnessTaskId, setDraggedHarnessTaskId] = useState<string | null>(null)
  const [snapshotPath, setSnapshotPath] = useState('')
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  const [tokenCopied, setTokenCopied] = useState(false)
  const [commitRulesDraft, setCommitRulesDraft] = useState('[]')
  const [commitRulesDirty, setCommitRulesDirty] = useState(false)
  const [harnessError, setHarnessError] = useState<string | null>(null)
  const [harnessBusy, setHarnessBusy] = useState(false)
  const [sessionDiffs, setSessionDiffs] = useState<Record<string, HarnessSessionDiff>>({})
  const [diffLoadingFor, setDiffLoadingFor] = useState<string | null>(null)
  const [startedSessionPrompt, setStartedSessionPrompt] = useState<string | null>(null)
  const [startedSessionPromptCopied, setStartedSessionPromptCopied] = useState(false)
  const [agentTaskMenu, setAgentTaskMenu] = useState<{
    kind: 'planning' | 'execution'
    id: string
    x: number
    y: number
  } | null>(null)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [annotationDrafts, setAnnotationDrafts] = useState<Record<string, string>>({})
  const [queueSuggestionDraft, setQueueSuggestionDraft] = useState<{
    suggestionId: string
    taskName: string
    taskDescription: string
  } | null>(null)
  const [activeTab, setActiveTab] = useState<
    'overview' | 'agents' | 'code' | 'knowledge' | 'conversations' | 'insights' | 'activity'
  >(() => (searchParams.get('tab') === 'agents' ? 'agents' : 'overview'))
  const [codeWorkspaceRoot, setCodeWorkspaceRoot] = useState<{
    label: string
    path: string
  } | null>(null)

  useEffect(() => {
    if (searchParams.get('tab') === 'agents') setActiveTab('agents')
  }, [searchParams])

  useEffect(() => {
    if (!projectsLoading && id && !projects.some((project) => project.id === id)) {
      navigate('/', { replace: true })
    }
  }, [id, navigate, projects, projectsLoading])

  const openCodeWorkspace = (root: { label: string; path: string }) => {
    setCodeWorkspaceRoot(root)
    setActiveTab('code')
  }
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
  const [planningTaskTitle, setPlanningTaskTitle] = useState('')
  const [planningTaskPriority, setPlanningTaskPriority] = useState<PlanningPriority>('medium')
  const [planningTaskStatus, setPlanningTaskStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [planningTaskMilestoneId, setPlanningTaskMilestoneId] = useState('')
  const [planningTaskAutoQueue, setPlanningTaskAutoQueue] = useState(false)
  const [planningTaskQuery, setPlanningTaskQuery] = useState('')
  const [planningTaskFilter, setPlanningTaskFilter] = useState<PlanningWorkItemStatus | 'all'>(
    'all'
  )
  const [selectedPlanningTaskId, setSelectedPlanningTaskId] = useState<string | null>(null)
  const [planningTaskEditTitle, setPlanningTaskEditTitle] = useState('')
  const [planningTaskEditDescription, setPlanningTaskEditDescription] = useState('')
  const [planningTaskEditStatus, setPlanningTaskEditStatus] =
    useState<PlanningWorkItemStatus>('backlog')
  const [planningTaskEditPriority, setPlanningTaskEditPriority] =
    useState<PlanningPriority>('medium')
  const [planningTaskEditMilestoneId, setPlanningTaskEditMilestoneId] = useState('')
  const [planningTaskEditCriteria, setPlanningTaskEditCriteria] = useState('')
  const [planningTaskEditAutoQueue, setPlanningTaskEditAutoQueue] = useState(false)
  const [planningTaskBusy, setPlanningTaskBusy] = useState(false)
  const [planningTaskError, setPlanningTaskError] = useState<string | null>(null)
  const [planningTaskNotice, setPlanningTaskNotice] = useState<string | null>(null)
  const planningLoadEpoch = useRef(0)
  const [nextTasksDraft, setNextTasksDraft] = useState<AINextTasksDraft | null>(null)
  const [nextTaskReviews, setNextTaskReviews] = useState<NextTaskReviewItem[]>([])
  const [nextTasksBusy, setNextTasksBusy] = useState(false)
  const [nextTasksError, setNextTasksError] = useState<string | null>(null)
  // During development, the renderer can update before the main process has
  // restarted. Keep the monitor readable across that short IPC-contract gap.
  const reviewSessions = harnessState?.reviewSessions ?? []
  const workspaceCapacity = harnessState?.workspaceCapacity ?? { used: 0, maximum: 4 }
  const workspaceSlotsFull =
    harnessState !== null && workspaceCapacity.used >= workspaceCapacity.maximum
  const loadProjectData = useCallback(async () => {
    if (!id) return
    const loadEpoch = ++planningLoadEpoch.current
    const found = projects.find((p) => p.id === id)
    if (found) {
      setProject(found)
      if (!isEditingNotes) {
        setNotes(found.notes || '')
      }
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
      const comparisonRes = await window.nexusAPI.getHarnessWorkspaceComparison(id)
      if (comparisonRes.ok) setWorkspaceComparison(comparisonRes.value)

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
  }, [id, projects, isEditingNotes])

  useEffect(() => {
    if (id) {
      loadProjectData()
      const interval = setInterval(loadProjectData, 15000)
      return () => clearInterval(interval)
    }
  }, [id, loadProjectData])

  useEffect(() => {
    if (!project || commitRulesDirty) return
    setCommitRulesDraft(JSON.stringify(project.harnessCommitRules ?? [], null, 2))
  }, [project, commitRulesDirty])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId !== id || update.field !== 'harness') return
        setHarnessState(update.data as HarnessProjectState)
      }),
    [id]
  )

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

  useEffect(() => {
    const conversations = agentConversations?.conversations ?? []
    setSelectedAgentConversationId((current) =>
      current && conversations.some((conversation) => conversation.id === current)
        ? current
        : conversations[0]?.id || null
    )
    const reports = agentConversations?.reportHistory ?? []
    setSelectedConversationReportId((current) =>
      current && reports.some((entry) => entry.report.reportId === current)
        ? current
        : reports[0]?.report.reportId || null
    )
  }, [agentConversations])

  useEffect(() => {
    if (!conversationReportContextMenu) return
    const close = () => setConversationReportContextMenu(null)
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
  }, [conversationReportContextMenu])

  const handleSaveNotes = async () => {
    if (project) {
      const res = await window.nexusAPI.updateProject(project.id, { notes })
      if (res.ok) {
        setProject(res.value)
        refreshProjects()
      }
      setIsEditingNotes(false)
    }
  }

  const handleOpenInExplorer = () => {
    if (project) {
      window.nexusAPI.openInExplorer(project.path)
    }
  }

  const refreshAgentConversations = async () => {
    if (!id) return
    const result = await window.nexusAPI.getAgentConversations(id)
    if (!result.ok) throw new Error(result.error)
    setAgentConversations(result.value)
  }

  const addAgentConversationFolder = async () => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.addAgentConversationSource(id)
      if (!result.ok) throw new Error(result.error)
      if (result.value) setAgentConversationImportResult(result.value)
      await refreshAgentConversations()
      if (result.value?.errors.length) {
        setAgentConversationError(result.value.errors.join('\n'))
      }
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not add an agent conversation folder'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const importAgentConversations = async () => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.importAgentConversations(id)
      if (!result.ok) throw new Error(result.error)
      setAgentConversationImportResult(result.value)
      await refreshAgentConversations()
      if (result.value.errors.length) setAgentConversationError(result.value.errors.join('\n'))
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not import conversations'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const removeAgentConversationFolder = async (folderPath: string) => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.removeAgentConversationSource(id, folderPath)
      if (!result.ok) throw new Error(result.error)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(error instanceof Error ? error.message : 'Could not remove folder')
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const generateAgentConversationReport = async () => {
    if (!id) return
    if (conversationReportPromptDirty) {
      setAgentConversationError('Save the current report prompt before generating a report.')
      return
    }
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.generateAgentConversationReport(id)
      if (!result.ok) throw new Error(result.error)
      setSelectedConversationReportId(result.value.reportId || null)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not generate conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const deleteAgentConversationReport = async (reportId: string) => {
    if (!id) return
    if (!confirm('Delete this saved report and its annotations?')) return
    setConversationReportContextMenu(null)
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.deleteAgentConversationReport(id, reportId)
      if (!result.ok) throw new Error(result.error)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not delete the conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const exportAgentConversationReport = async (reportId: string) => {
    if (!id) return
    setConversationReportContextMenu(null)
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.exportAgentConversationReport(id, reportId)
      if (!result.ok) throw new Error(result.error)
      if (result.value) setAgentConversationNotice('Report exported')
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not export the conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const focusConversationReportAnnotation = (reportId: string) => {
    setSelectedConversationReportId(reportId)
    setConversationReportContextMenu(null)
    window.setTimeout(() => conversationReportAnnotationInputRef.current?.focus(), 0)
  }

  const saveAgentConversationReportPrompt = async () => {
    const prompt = conversationReportPromptDraft.trim()
    if (!prompt) {
      setAgentConversationError('Enter a report prompt before saving it.')
      return
    }
    setConversationReportPromptSaving(true)
    setAgentConversationError(null)
    setConversationReportPromptNotice(null)
    try {
      const result = await window.nexusAPI.updateConfig({
        ai: { agentConversationReportPrompt: prompt }
      })
      if (!result.ok) throw new Error(result.error)
      setConversationReportPromptDraft(
        result.value.ai.agentConversationReportPrompt || DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
      )
      conversationReportPromptDirtyRef.current = false
      setConversationReportPromptDirty(false)
      setConversationReportPromptNotice('Saved')
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not save the report prompt'
      )
    } finally {
      setConversationReportPromptSaving(false)
    }
  }

  const updateAgentConversationReportPrompt = (value: string) => {
    conversationReportPromptDirtyRef.current = true
    setConversationReportPromptDirty(true)
    setConversationReportPromptNotice(null)
    setConversationReportPromptDraft(value)
  }

  const annotateAgentConversationReport = async (reportId: string) => {
    if (!id) return
    const annotation = conversationReportAnnotationDrafts[reportId]?.trim() || ''
    if (!annotation) {
      setAgentConversationError('Enter an annotation before sending it to the AI.')
      return
    }
    setConversationReportAnnotationBusy(reportId)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.annotateAgentConversationReport(id, reportId, annotation)
      if (!result.ok) throw new Error(result.error)
      setConversationReportAnnotationDrafts((current) => ({ ...current, [reportId]: '' }))
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not send the annotation to the AI'
      )
    } finally {
      setConversationReportAnnotationBusy(null)
    }
  }

  const addKnowledgeFolder = async () => {
    if (!id) return
    if (typeof window.nexusAPI.addProjectKnowledgeFolder !== 'function') {
      setKnowledgeError(
        'Nexus was updated while this window was open. Fully restart the desktop app to add document folders.'
      )
      return
    }
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.addProjectKnowledgeFolder(id)
      if (!result.ok) throw new Error(result.error)
      if (!result.value) return
      const refreshed = await window.nexusAPI.getProjectKnowledge(id)
      if (refreshed.ok) setKnowledge(refreshed.value)
      if (result.value.errors.length)
        setKnowledgeError(
          `${result.value.indexed} documents indexed; ${result.value.errors.length} could not be read.`
        )
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not add document folder')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const removeKnowledgeFolder = async (folderPath: string) => {
    if (!id || typeof window.nexusAPI.removeProjectKnowledgeFolder !== 'function') return
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.removeProjectKnowledgeFolder(id, folderPath)
      if (!result.ok) throw new Error(result.error)
      const refreshed = await window.nexusAPI.getProjectKnowledge(id)
      if (refreshed.ok) setKnowledge(refreshed.value)
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not remove document folder')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const clearProjectKnowledge = async () => {
    if (!id || typeof window.nexusAPI.clearProjectKnowledge !== 'function') return
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.clearProjectKnowledge(id)
      if (!result.ok) throw new Error(result.error)
      setKnowledge({
        documents: [],
        folders: [],
        lastScanAt: null,
        summary: knowledge?.summary ?? null
      })
      setKnowledgeIgnores([])
      setSelectedKnowledgeId(null)
      setKnowledgeFeedback('')
      setShowClearKnowledgeConfirm(false)
    } catch (error) {
      setKnowledgeError(
        error instanceof Error ? error.message : 'Could not reset document tracking'
      )
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const reviewKnowledge = async (
    document: ProjectKnowledgeDocument,
    status: ProjectKnowledgeDocument['status']
  ) => {
    if (!id) return
    if (typeof window.nexusAPI.updateProjectKnowledge !== 'function') {
      setKnowledgeError('Fully restart Nexus to load the updated Knowledge controls.')
      return
    }
    const result = await window.nexusAPI.updateProjectKnowledge(id, document.id, {
      status,
      feedback: knowledgeFeedback
    })
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledge((current) =>
      current
        ? {
            ...current,
            documents: current.documents.map((item) =>
              item.id === result.value.id ? result.value : item
            )
          }
        : current
    )
  }

  const copyEngineeringPrompt = async (document: ProjectKnowledgeDocument) => {
    if (!id) return
    if (typeof window.nexusAPI.generateKnowledgePrompt !== 'function') {
      setKnowledgeError('Fully restart Nexus to load engineering prompt generation.')
      return
    }
    const result = await window.nexusAPI.generateKnowledgePrompt(id, document.id)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    const copied = await window.nexusAPI.copyText(result.value)
    if (!copied.ok) setKnowledgeError(copied.error)
  }

  const regenerateKnowledge = async (document: ProjectKnowledgeDocument) => {
    if (!id) return
    if (typeof window.nexusAPI.regenerateProjectKnowledge !== 'function') {
      setKnowledgeError('Fully restart Nexus to load AI knowledge regeneration.')
      return
    }
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.regenerateProjectKnowledge(
        id,
        document.id,
        knowledgeFeedback
      )
      if (!result.ok) throw new Error(result.error)
      setKnowledge((current) =>
        current
          ? {
              ...current,
              documents: current.documents.map((item) =>
                item.id === result.value.id ? result.value : item
              )
            }
          : current
      )
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not regenerate knowledge')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const confirmIgnoreKnowledge = async () => {
    if (!id || !ignoreKnowledgeTarget) return
    if (typeof window.nexusAPI.ignoreProjectKnowledgeFile !== 'function') {
      setKnowledgeError('Fully restart Nexus to load permanent Knowledge ignores.')
      return
    }
    setKnowledgeBusy(true)
    const result = await window.nexusAPI.ignoreProjectKnowledgeFile(id, ignoreKnowledgeTarget.id)
    setKnowledgeBusy(false)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledgeIgnores((current) =>
      [
        ...current.filter((item) => item.relativePath !== result.value.relativePath),
        result.value
      ].sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    )
    setKnowledge((current) =>
      current
        ? {
            ...current,
            documents: current.documents.filter((item) => item.id !== ignoreKnowledgeTarget.id)
          }
        : current
    )
    setSelectedKnowledgeId(null)
    setIgnoreKnowledgeTarget(null)
  }

  const restoreKnowledgeFile = async (relativePath: string) => {
    if (!id || typeof window.nexusAPI.restoreProjectKnowledgeFile !== 'function') return
    const result = await window.nexusAPI.restoreProjectKnowledgeFile(id, relativePath)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledgeIgnores((current) => current.filter((item) => item.relativePath !== relativePath))
  }

  const createPlanningTask = async () => {
    if (!id || !planningTaskTitle.trim()) return
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    try {
      const result = await window.nexusAPI.createPlanningWorkItem(id, {
        title: planningTaskTitle,
        status: planningTaskStatus,
        priority: planningTaskPriority,
        milestoneId: planningTaskMilestoneId || null,
        autoQueue: planningTaskAutoQueue
      })
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) => [result.value, ...current])
      setPlanningTaskTitle('')
      setPlanningTaskAutoQueue(false)
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to create task')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const generateNextTasks = async () => {
    if (!id) return
    setNextTasksBusy(true)
    setNextTasksError(null)
    try {
      const result = await window.nexusAPI.generateAINextTasks(id)
      if (!result.ok) throw new Error(result.error)
      setNextTasksDraft(result.value)
      setNextTaskReviews(
        result.value.suggestions.map((suggestion, suggestionIndex) => ({
          suggestionIndex,
          included: true,
          title: suggestion.title,
          description: suggestion.description,
          priority: suggestion.priority,
          acceptanceCriteria: suggestion.acceptanceCriteria.join('\n'),
          milestoneId: '',
          status: 'backlog'
        }))
      )
    } catch (error) {
      setNextTasksError(
        error instanceof Error ? error.message : 'Failed to generate the next five tasks'
      )
    } finally {
      setNextTasksBusy(false)
    }
  }

  const updateNextTaskReview = (suggestionIndex: number, updates: Partial<NextTaskReviewItem>) => {
    setNextTaskReviews((current) =>
      current.map((item) =>
        item.suggestionIndex === suggestionIndex ? { ...item, ...updates } : item
      )
    )
  }

  const closeNextTasksDraft = () => {
    if (nextTasksBusy) return
    setNextTasksDraft(null)
    setNextTaskReviews([])
    setNextTasksError(null)
  }

  const approveNextTasks = async () => {
    if (!id || !nextTasksDraft) return
    const selected = nextTaskReviews.filter((item) => item.included)
    if (selected.length === 0) {
      setNextTasksError('Restore at least one task before approving the draft')
      return
    }
    if (selected.some((item) => !item.title.trim())) {
      setNextTasksError('Every approved task needs a title')
      return
    }
    setNextTasksBusy(true)
    setNextTasksError(null)
    try {
      const result = await window.nexusAPI.approveAINextTasks(
        id,
        nextTasksDraft.draftId,
        selected.map((item) => ({
          suggestionIndex: item.suggestionIndex,
          title: item.title,
          description: item.description,
          priority: item.priority,
          acceptanceCriteria: item.acceptanceCriteria
            .split('\n')
            .map((criterion) => criterion.trim())
            .filter(Boolean),
          milestoneId: item.milestoneId || null,
          status: item.status
        }))
      )
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
      setNextTasksDraft(null)
      setNextTaskReviews([])
    } catch (error) {
      setNextTasksError(
        error instanceof Error ? error.message : 'Failed to approve the selected tasks'
      )
    } finally {
      setNextTasksBusy(false)
    }
  }

  const openPlanningTask = (task: PlanningWorkItem) => {
    setSelectedPlanningTaskId(task.id)
    setPlanningTaskEditTitle(task.title)
    setPlanningTaskEditDescription(task.description)
    setPlanningTaskEditStatus(task.status)
    setPlanningTaskEditPriority(task.priority)
    setPlanningTaskEditMilestoneId(task.milestoneId ?? '')
    setPlanningTaskEditCriteria(task.acceptanceCriteria.join('\n'))
    setPlanningTaskEditAutoQueue(task.autoQueue)
    setPlanningTaskError(null)
  }

  const updatePlanningTask = async (
    task: PlanningWorkItem,
    updates: Parameters<typeof window.nexusAPI.updatePlanningWorkItem>[1]
  ) => {
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(task.id, updates)
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) =>
        current.map((candidate) => (candidate.id === result.value.id ? result.value : candidate))
      )
      return result.value
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to update task')
      return null
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const savePlanningTask = async () => {
    const task = planningWorkItems.find((candidate) => candidate.id === selectedPlanningTaskId)
    if (!task) return
    const saved = await updatePlanningTask(task, {
      title: planningTaskEditTitle,
      description: planningTaskEditDescription,
      status: task.linkedHarnessTaskId ? undefined : planningTaskEditStatus,
      priority: planningTaskEditPriority,
      milestoneId: planningTaskEditMilestoneId || null,
      acceptanceCriteria: planningTaskEditCriteria
        .split('\n')
        .map((criterion) => criterion.trim())
        .filter(Boolean),
      autoQueue: planningTaskEditAutoQueue
    })
    if (saved) setSelectedPlanningTaskId(null)
  }

  const queuePlanningTask = async (task: PlanningWorkItem) => {
    // Queueing is itself the explicit human action. Avoid a renderer-native
    // confirm dialog here: on Windows it can fail to surface just like the
    // native select popups, making this button look inert.
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    setPlanningTaskNotice(null)
    try {
      const result = await window.nexusAPI.queuePlanningWorkItem(task.projectId, task.id)
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) =>
        current.map((candidate) =>
          candidate.id === result.value.workItem.id ? result.value.workItem : candidate
        )
      )
      // Invalidate any poll that began before the handoff was created. The
      // old response otherwise makes a successful click look like a no-op.
      planningLoadEpoch.current += 1
      const harnessResult = await window.nexusAPI.getHarnessState(task.projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to queue task')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const queueBacklogTasks = async (tasks: PlanningWorkItem[]) => {
    const taskById = new Map(planningWorkItems.map((item) => [item.id, item]))
    const eligible = tasks.filter(
      (task) =>
        task.status === 'backlog' &&
        !task.linkedHarnessTaskId &&
        task.dependencyIds.every((dependencyId) => taskById.get(dependencyId)?.status === 'done')
    )
    const blocked = tasks.length - eligible.length
    if (eligible.length === 0) {
      setPlanningTaskError(
        blocked > 0
          ? 'Backlog tasks with incomplete dependencies cannot be queued yet.'
          : 'There are no unqueued backlog tasks to send to the agent queue.'
      )
      return
    }

    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    setPlanningTaskNotice(null)
    // Prevent an older list poll from replacing the successful batch result.
    planningLoadEpoch.current += 1
    const updated = new Map<string, PlanningWorkItem>()
    const failures: string[] = []
    try {
      for (const task of eligible) {
        const readyResult = await window.nexusAPI.updatePlanningWorkItem(task.id, {
          status: 'ready'
        })
        if (!readyResult.ok) {
          failures.push(`${task.title}: ${readyResult.error}`)
          continue
        }
        const queueResult = await window.nexusAPI.queuePlanningWorkItem(task.projectId, task.id)
        if (!queueResult.ok) {
          failures.push(`${task.title}: ${queueResult.error}`)
          updated.set(task.id, readyResult.value)
          continue
        }
        updated.set(task.id, queueResult.value.workItem)
      }
      if (updated.size > 0) {
        setPlanningWorkItems((current) => current.map((task) => updated.get(task.id) ?? task))
      }
      const harnessResult = await window.nexusAPI.getHarnessState(tasks[0].projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
      const queued = [...updated.values()].filter((task) => task.linkedHarnessTaskId).length
      setPlanningTaskNotice(
        `Queued ${queued} backlog ${queued === 1 ? 'task' : 'tasks'}${blocked ? `; ${blocked} blocked by dependencies` : ''}.`
      )
      if (failures.length > 0) {
        setPlanningTaskError(`Could not queue ${failures.length} task(s): ${failures.join(' ')}`)
      }
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to queue backlog tasks')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const deletePlanningTask = async (task: PlanningWorkItem) => {
    if (!confirm(`Delete "${task.title}"?\n\nThis permanently removes the planning record.`)) return
    const result = await window.nexusAPI.deletePlanningWorkItem(task.id)
    if (!result.ok) {
      setPlanningTaskError(result.error)
      return
    }
    setPlanningWorkItems((current) => current.filter((item) => item.id !== task.id))
  }

  const copyPlanningTaskHandoff = async (task: PlanningWorkItem) => {
    const result = await window.nexusAPI.getPlanningAgentHandoff(task.projectId, task.id)
    if (!result.ok) {
      setPlanningTaskError(result.error)
      return
    }
    const copied = await window.nexusAPI.copyText(result.value)
    if (!copied.ok) {
      setPlanningTaskError(copied.error)
      return
    }
  }

  const runHarnessAction = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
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

  const persistHarnessQueueOrder = async (orderedTaskIds: string[]) => {
    if (!id) return false
    setHarnessBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.reorderHarnessTasks(id, orderedTaskIds)
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
      return true
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to reorder queue')
      return false
    } finally {
      setHarnessBusy(false)
      setDraggedHarnessTaskId(null)
    }
  }

  const moveHarnessTask = async (sourceTaskId: string, targetTaskId: string) => {
    if (sourceTaskId === targetTaskId) return
    const orderedTaskIds = runnableHarnessTasks.map((task) => task.id)
    const sourceIndex = orderedTaskIds.indexOf(sourceTaskId)
    const targetIndex = orderedTaskIds.indexOf(targetTaskId)
    if (sourceIndex < 0 || targetIndex < 0) return
    const [moved] = orderedTaskIds.splice(sourceIndex, 1)
    orderedTaskIds.splice(targetIndex, 0, moved)
    await persistHarnessQueueOrder(orderedTaskIds)
  }

  const nudgeHarnessTask = async (taskId: string, direction: -1 | 1) => {
    const orderedTaskIds = runnableHarnessTasks.map((task) => task.id)
    const sourceIndex = orderedTaskIds.indexOf(taskId)
    const targetIndex = sourceIndex + direction
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= orderedTaskIds.length) return
    ;[orderedTaskIds[sourceIndex], orderedTaskIds[targetIndex]] = [
      orderedTaskIds[targetIndex],
      orderedTaskIds[sourceIndex]
    ]
    await persistHarnessQueueOrder(orderedTaskIds)
  }

  const sortHarnessQueueByPriority = async () => {
    const weight: Record<PlanningPriority, number> = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1
    }
    const orderedTaskIds = runnableHarnessTasks
      .map((task, index) => ({
        task,
        index,
        priority:
          planningWorkItems.find(
            (item) => item.linkedHarnessTaskId === task.id || item.id === task.planningWorkItemId
          )?.priority ?? task.priority
      }))
      .sort(
        (left, right) => weight[right.priority] - weight[left.priority] || left.index - right.index
      )
      .map(({ task }) => task.id)
    await persistHarnessQueueOrder(orderedTaskIds)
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

  const toggleSessionDiff = async (sessionId: string) => {
    if (sessionDiffs[sessionId]) {
      setSessionDiffs((prev) => {
        const next = { ...prev }
        delete next[sessionId]
        return next
      })
      return
    }
    setDiffLoadingFor(sessionId)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.getHarnessSessionDiff(id!, sessionId)
      if (!result.ok) {
        setHarnessError(result.error || 'Failed to load diff')
        return
      }
      setSessionDiffs((prev) => ({ ...prev, [sessionId]: result.value }))
    } catch (error) {
      setHarnessError(error instanceof Error ? error.message : 'Failed to load diff')
    } finally {
      setDiffLoadingFor(null)
    }
  }

  const confirmDiscardWorkspace = (session: HarnessSession): boolean => {
    const diff = sessionDiffs[session.id]
    const changes = diff
      ? diff.filesChanged === 0
        ? `No changes relative to ${diff.baseBranch} will be lost.`
        : `${diff.filesChanged} changed ${diff.filesChanged === 1 ? 'file' : 'files'} will be permanently discarded.`
      : 'Review the diff before discarding if you need to keep any session changes.'
    return confirm(
      `Discard completed workspace for "${session.title}"?\n\n${changes}\n\nThis removes only this finished session's isolated branch and workspace, freeing ${session.workspace?.slotId ?? 'a'} slot. It does not start, remove, or change any queued task.`
    )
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

  /**
   * Re-derives the one-time launch prompt for a session that is already
   * starting/claimed. The prompt itself is never persisted - only shown once
   * in `startedSessionPrompt` - so if the human navigates away, reloads, or
   * simply loses the copy, this is the only way back to it. The session's
   * token is still valid and still in harness state, so nothing here is
   * regenerated - it's the exact same credential the agent should use.
   */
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

  /**
   * Creates the session first, then hands back a prompt meant to be pasted
   * into the Code tab's command runner (pointed at the session's isolated
   * workspace) - the agent's work happens inside the boundary instead of
   * trying to enter it after the fact.
   */
  const startSandboxedSession = async () => {
    setHarnessBusy(true)
    setHarnessError(null)
    setStartedSessionPrompt(null)
    try {
      // This value is intentionally fetched at the point of use. The view's
      // background load can still be in flight when the human starts a task;
      // using its initial null state used to create `127.0.0.1:/harness/...`.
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
      // Claiming happens with session creation so a launch is always bounded
      // to exactly one item of work.
      const startResult = await window.nexusAPI.startHarnessTaskSession(id!, task.id)
      if (!startResult.ok) {
        setHarnessError(startResult.error)
        return
      }
      const session = startResult.value
      if (session.workspace) {
        openCodeWorkspace({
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

  const projectedPlanningTaskStatus = (task: PlanningWorkItem): PlanningWorkItemStatus => {
    if (!task.linkedHarnessTaskId) return task.status
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    if (!harnessTask || harnessTask.status === 'pending' || harnessTask.status === 'cancelled')
      return 'ready'
    if (harnessTask.status === 'claimed') return 'active'
    return harnessState?.reviewSessions.some((session) => session.id === harnessTask.claimedBy)
      ? 'review'
      : 'done'
  }
  const hasAvailableHandoff = (task: PlanningWorkItem): boolean => {
    if (!task.linkedHarnessTaskId) return false
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    return (
      !!harnessTask &&
      harnessTask.status === 'pending' &&
      !harnessTask.reservedBy &&
      !harnessTask.claimedBy
    )
  }
  const canDeletePlanningTask = (task: PlanningWorkItem): boolean => {
    if (!task.linkedHarnessTaskId) return true
    const linked = harnessState?.taskQueue.find((item) => item.id === task.linkedHarnessTaskId)
    return !linked || linked.status === 'cancelled'
  }
  const filteredPlanningTasks = planningWorkItems.filter((task) => {
    const query = planningTaskQuery.trim().toLowerCase()
    return (
      (planningTaskFilter === 'all' || projectedPlanningTaskStatus(task) === planningTaskFilter) &&
      (!query ||
        task.title.toLowerCase().includes(query) ||
        task.description.toLowerCase().includes(query) ||
        task.labels.some((label) => label.toLowerCase().includes(query)))
    )
  })
  const eligibleBacklogTasks = filteredPlanningTasks.filter((task) => {
    if (task.status !== 'backlog' || task.linkedHarnessTaskId) return false
    return task.dependencyIds.every(
      (dependencyId) =>
        planningWorkItems.find((candidate) => candidate.id === dependencyId)?.status === 'done'
    )
  })
  const blockedBacklogTaskCount =
    planningTaskFilter === 'backlog'
      ? filteredPlanningTasks.length - eligibleBacklogTasks.length
      : 0
  const selectedPlanningTask =
    planningWorkItems.find((task) => task.id === selectedPlanningTaskId) ?? null
  const reviewWorkspaceForTask = (task: PlanningWorkItem) => {
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    const session = [...reviewSessions, ...(harnessState?.activeSessions ?? [])].find(
      (candidate) => candidate.id === harnessTask?.claimedBy
    )
    if (!session) return
    document.getElementById(`harness-session-${session.id}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    })
  }
  const planningTasksByStatus = new Map(
    PROJECT_TASK_STATUSES.map(({ value }) => [
      value,
      planningWorkItems.filter((task) => projectedPlanningTaskStatus(task) === value).length
    ])
  )
  const runnableHarnessTasks =
    harnessState?.taskQueue.filter((task) => task.status === 'pending' && !task.reservedBy) ?? []
  const harnessTaskCounts = new Map(
    HARNESS_TASK_FILTERS.map(({ value }) => [
      value,
      value === 'all'
        ? (harnessState?.taskQueue.filter((task) =>
            ['queued', 'starting', 'claimed'].includes(getHarnessTaskStage(task))
          ).length ?? 0)
        : (harnessState?.taskQueue.filter((task) => getHarnessTaskStage(task) === value).length ??
          0)
    ])
  )
  const filteredHarnessTasks = (harnessState?.taskQueue ?? []).filter((task) => {
    const query = harnessTaskQuery.trim().toLowerCase()
    const linkedWork = planningWorkItems.find(
      (item) => item.linkedHarnessTaskId === task.id || item.id === task.planningWorkItemId
    )
    const priority = linkedWork?.priority ?? task.priority
    return (
      (harnessTaskFilter === 'all'
        ? !['complete', 'cancelled'].includes(getHarnessTaskStage(task))
        : getHarnessTaskStage(task) === harnessTaskFilter) &&
      (harnessTaskPriorityFilter === 'all' || priority === harnessTaskPriorityFilter) &&
      (!query ||
        task.title.toLowerCase().includes(query) ||
        task.details.toLowerCase().includes(query) ||
        linkedWork?.title.toLowerCase().includes(query))
    )
  })
  const codeWorkspaceRoots = [
    ...(workspaceComparison?.controlPath
      ? [
          {
            label: 'Nexus private control (default)',
            path: workspaceComparison.controlPath
          }
        ]
      : []),
    ...[...(harnessState?.activeSessions ?? []), ...reviewSessions]
      .filter(
        (
          session
        ): session is typeof session & { workspace: NonNullable<typeof session.workspace> } =>
          Boolean(session.workspace)
      )
      .map((session) => ({
        label: `Agent: ${session.title} (${session.workspace.slotId})`,
        path: session.workspace.worktreePath
      })),
    ...(project ? [{ label: `Human checkout: ${project.name}`, path: project.path }] : [])
  ]
  const reportHistory = agentConversations?.reportHistory ?? []
  const selectedReportEntry =
    reportHistory.find((entry) => entry.report.reportId === selectedConversationReportId) ??
    reportHistory[0] ??
    null
  const selectedReport = selectedReportEntry?.report ?? null
  const selectedReportAnnotations = selectedReportEntry?.annotations ?? []

  if (!project) return <div className="nexus-project-detail-loading">Loading project...</div>

  return (
    <div className="nexus-project-detail-container">
      <header className="nexus-project-detail-header">
        <div className="nexus-project-detail-title-row">
          <span
            className="nexus-project-detail-dot"
            style={{ backgroundColor: project.color || '#3b82f6' }}
          ></span>
          <h1>{project.name}</h1>
          <div className="nexus-project-detail-badges">
            {project.tags?.map((t: string) => (
              <span key={t} className="nexus-project-detail-badge">
                {t}
              </span>
            ))}
          </div>
        </div>

        <div
          className="nexus-project-detail-path"
          onClick={handleOpenInExplorer}
          title="Click to open in Explorer"
        >
          {project.path}
        </div>

        <div className="nexus-project-detail-notes">
          {isEditingNotes ? (
            <div className="nexus-project-detail-notes-edit">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add project notes here..."
              />
              <div className="nexus-project-detail-notes-actions">
                <button onClick={handleSaveNotes} className="nexus-project-detail-btn-primary">
                  Save
                </button>
                <button
                  onClick={() => {
                    setNotes(project.notes || '')
                    setIsEditingNotes(false)
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div
              className="nexus-project-detail-notes-display"
              onClick={() => setIsEditingNotes(true)}
            >
              {project.notes ? (
                <p>{project.notes}</p>
              ) : (
                <p className="nexus-project-detail-empty-notes">Click to add notes...</p>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="nexus-project-detail-tabs" role="tablist" aria-label="Project sections">
        {[
          ['overview', 'Overview'],
          ['agents', 'Agents'],
          ['code', 'Code'],
          ['knowledge', 'Knowledge'],
          ['conversations', 'Agent conversations'],
          ['insights', 'AI review'],
          ['activity', 'Activity']
        ].map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            className={activeTab === tab ? 'active' : ''}
            onClick={() => setActiveTab(tab as typeof activeTab)}
          >
            {label}
            {tab === 'agents' && planningWorkItems.length > 0 && (
              <span className="nexus-tab-count">
                {
                  planningWorkItems.filter((task) => projectedPlanningTaskStatus(task) !== 'done')
                    .length
                }
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="nexus-project-detail-tab-header">
        {activeTab === 'overview' && (
          <>
            <h2>Overview</h2>
            <p>Project notes, Git state, and recent commits.</p>
          </>
        )}
        {activeTab === 'agents' && (
          <>
            <h2>Agents</h2>
            <p>Plan and prioritize project tasks, queue ready work, and manage agent execution.</p>
          </>
        )}
        {activeTab === 'code' && (
          <>
            <h2>Code</h2>
            <p>
              Work in Nexus&apos;s private control checkout by default. Your project checkout
              remains available as an explicit human workspace.
            </p>
          </>
        )}
        {activeTab === 'knowledge' && (
          <>
            <h2>Knowledge</h2>
            <p>Read-only document index, review decisions, and engineering handoffs.</p>
          </>
        )}
        {activeTab === 'conversations' && (
          <>
            <h2>Agent conversations</h2>
            <p>
              Read-only imports from user-approved Codex, Claude, or other JSONL session folders.
            </p>
          </>
        )}
        {activeTab === 'insights' && (
          <>
            <h2>AI review</h2>
            <p>Review evidence-based improvement suggestions before preparing a handoff.</p>
          </>
        )}
        {activeTab === 'activity' && (
          <>
            <h2>Activity</h2>
            <p>Watcher status and recent project changes.</p>
          </>
        )}
      </div>

      <div className={`nexus-project-detail-grid nexus-project-detail-grid--${activeTab}`}>
        <div className="nexus-project-detail-col-left">
          {activeTab === 'overview' && (
            <>
              <div className="nexus-project-detail-card nexus-project-summary">
                <div className="nexus-knowledge-toolbar">
                  <div>
                    <span className="nexus-project-task-kicker">LATEST AI SUMMARY</span>
                    <h2>{projectBrief?.headline ?? 'No project summary yet'}</h2>
                  </div>
                  <button
                    className="nexus-project-detail-btn-secondary"
                    disabled={knowledgeBusy}
                    onClick={async () => {
                      if (!id) return
                      setKnowledgeBusy(true)
                      const result = await window.nexusAPI.generateAIProjectBrief(id)
                      if (result.ok) setProjectBrief(result.value)
                      else setKnowledgeError(result.error)
                      setKnowledgeBusy(false)
                    }}
                  >
                    {projectBrief ? 'Refresh summary' : 'Generate summary'}
                  </button>
                </div>
                {projectBrief ? (
                  <>
                    <p>{projectBrief.summary}</p>
                    <small>
                      Generated {formatDistanceToNow(new Date(projectBrief.generatedAt))} ago ·{' '}
                      {projectBrief.model}
                    </small>
                  </>
                ) : (
                  <p className="nexus-project-detail-empty">
                    Generate an evidence-bounded summary from Nexus planning and agent records.
                  </p>
                )}
              </div>
              <div className="nexus-project-detail-card">
                <h2>Git Status</h2>
                {gitState && gitState.isGitRepo ? (
                  <div className="nexus-project-detail-git">
                    <div className="nexus-project-detail-git-branch">
                      <span className="nexus-project-detail-icon">ᚠ</span>{' '}
                      {gitState.currentBranch || 'N/A'}
                    </div>

                    <div className="nexus-project-detail-git-stats">
                      <div className="nexus-project-detail-git-stat">
                        <span className="label">Modified</span>
                        <span
                          className={`value ${gitState.workingTreeStatus.modified > 0 ? 'warning' : ''}`}
                        >
                          {gitState.workingTreeStatus.modified}
                        </span>
                      </div>
                      <div className="nexus-project-detail-git-stat">
                        <span className="label">Untracked</span>
                        <span
                          className={`value ${gitState.workingTreeStatus.untracked > 0 ? 'info' : ''}`}
                        >
                          {gitState.workingTreeStatus.untracked}
                        </span>
                      </div>
                      <div className="nexus-project-detail-git-stat">
                        <span className="label">Staged</span>
                        <span
                          className={`value ${gitState.workingTreeStatus.staged > 0 ? 'success' : ''}`}
                        >
                          {gitState.workingTreeStatus.staged}
                        </span>
                      </div>
                      <div className="nexus-project-detail-git-stat">
                        <span className="label">Conflicted</span>
                        <span
                          className={`value ${gitState.workingTreeStatus.conflicted > 0 ? 'danger' : ''}`}
                        >
                          {gitState.workingTreeStatus.conflicted}
                        </span>
                      </div>
                    </div>

                    {recentCommits.length > 0 && (
                      <div className="nexus-project-detail-commits">
                        <h3>Recent Commits</h3>
                        <ul className="nexus-project-detail-commit-list">
                          {recentCommits.map((c) => (
                            <li key={c.hash}>
                              <span className="nexus-project-detail-commit-hash">
                                {c.abbreviatedHash || c.hash.substring(0, 7)}
                              </span>
                              <span className="nexus-project-detail-commit-msg" title={c.message}>
                                {c.message}
                              </span>
                              <span className="nexus-project-detail-commit-time">
                                {c.date ? formatDistanceToNow(new Date(c.date)) + ' ago' : ''}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="nexus-project-detail-empty">No Git repository detected.</p>
                )}
              </div>
            </>
          )}

          {activeTab === 'code' && project && id && (
            <CodeWorkspace
              projectId={id}
              roots={codeWorkspaceRoots}
              selectedRoot={codeWorkspaceRoot ?? codeWorkspaceRoots[0]}
              onSelectRoot={setCodeWorkspaceRoot}
            />
          )}

          {activeTab === 'knowledge' &&
            (() => {
              const selected =
                knowledge?.documents.find((item) => item.id === selectedKnowledgeId) ??
                knowledge?.documents[0]
              return (
                <div className="nexus-project-detail-card nexus-knowledge-card">
                  <div className="nexus-knowledge-toolbar">
                    <div>
                      <h2>Project documents</h2>
                      <p>{knowledge?.documents.length ?? 0} indexed · text/document formats only</p>
                    </div>
                    <div className="nexus-knowledge-toolbar-actions">
                      <button
                        className="nexus-project-detail-btn-primary"
                        disabled={knowledgeBusy}
                        onClick={() => void addKnowledgeFolder()}
                      >
                        {knowledgeBusy ? 'Adding…' : 'Add folder'}
                      </button>
                      <button
                        className="nexus-knowledge-reset-button"
                        disabled={
                          knowledgeBusy ||
                          !(
                            knowledge?.documents.length ||
                            knowledge?.folders.length ||
                            knowledgeIgnores.length
                          )
                        }
                        onClick={() => setShowClearKnowledgeConfirm(true)}
                      >
                        Reset tracking
                      </button>
                    </div>
                  </div>
                  <p className="nexus-knowledge-safety">
                    Reads MD, MDX, TXT, CSV, TSV, PDF, RST and AsciiDoc up to 5 MB. Folders are
                    scanned non-recursively every 15 minutes. Code, styles, dependencies, build
                    output and symlinks are excluded.
                  </p>
                  {knowledgeError && (
                    <div className="nexus-project-tasks-error">{knowledgeError}</div>
                  )}
                  <details className="nexus-knowledge-ignores" open>
                    <summary>Watched folders ({knowledge?.folders.length ?? 0})</summary>
                    {knowledge?.folders.length ? (
                      <ul>
                        {knowledge.folders.map((folder) => (
                          <li key={folder.path}>
                            <span>{folder.path}</span>
                            <button
                              disabled={knowledgeBusy}
                              onClick={() => void removeKnowledgeFolder(folder.path)}
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>Add a folder to begin indexing its documents.</p>
                    )}
                  </details>
                  <div className="nexus-knowledge-browser">
                    <nav className="nexus-knowledge-files" aria-label="Indexed project documents">
                      {knowledge?.documents.map((item) => (
                        <button
                          key={item.id}
                          className={selected?.id === item.id ? 'active' : ''}
                          onClick={() => {
                            setSelectedKnowledgeId(item.id)
                            setKnowledgeFeedback(item.feedback)
                          }}
                        >
                          <span>{item.relativePath}</span>
                          <small>{item.status}</small>
                        </button>
                      ))}
                      {!knowledge?.documents.length && <p>No documents indexed yet.</p>}
                    </nav>
                    <section className="nexus-knowledge-viewer">
                      {selected ? (
                        <>
                          <header>
                            <div>
                              <h3>{selected.title}</h3>
                              <small>
                                {selected.relativePath} · {(selected.sizeBytes / 1024).toFixed(1)}{' '}
                                KB
                              </small>
                            </div>
                            <span className={`nexus-knowledge-status ${selected.status}`}>
                              {selected.status}
                            </span>
                          </header>
                          <pre>{selected.content}</pre>
                          <label>
                            Tell Nexus what to change or remember
                            <textarea
                              value={knowledgeFeedback}
                              onChange={(event) => setKnowledgeFeedback(event.target.value)}
                              placeholder="This idea is wrong because… / Keep this, but remove…"
                            />
                          </label>
                          <div className="nexus-knowledge-actions">
                            <button onClick={() => void reviewKnowledge(selected, 'rejected')}>
                              Reject
                            </button>
                            <button onClick={() => void reviewKnowledge(selected, 'needs-review')}>
                              Save feedback
                            </button>
                            <button onClick={() => void reviewKnowledge(selected, 'accepted')}>
                              Accept
                            </button>
                            <button
                              disabled={knowledgeBusy || !knowledgeFeedback.trim()}
                              onClick={() => void regenerateKnowledge(selected)}
                            >
                              {knowledgeBusy ? 'Regenerating…' : 'Regenerate with feedback'}
                            </button>
                            <button
                              className="nexus-project-detail-btn-primary"
                              onClick={() => void copyEngineeringPrompt(selected)}
                            >
                              Copy engineering prompt
                            </button>
                            <button
                              className="nexus-knowledge-ignore-button"
                              onClick={() => setIgnoreKnowledgeTarget(selected)}
                            >
                              Ignore file...
                            </button>
                          </div>
                        </>
                      ) : (
                        <p>Select a document to review it.</p>
                      )}
                    </section>
                  </div>
                  <details className="nexus-knowledge-ignores">
                    <summary>Ignored files ({knowledgeIgnores.length})</summary>
                    {knowledgeIgnores.length ? (
                      <ul>
                        {knowledgeIgnores.map((item) => (
                          <li key={item.relativePath}>
                            <span>{item.relativePath}</span>
                            <button onClick={() => void restoreKnowledgeFile(item.relativePath)}>
                              Restore
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No files are permanently ignored.</p>
                    )}
                  </details>
                </div>
              )
            })()}

          {activeTab === 'conversations' && (
            <div className="nexus-project-detail-card nexus-conversations-card">
              <div className="nexus-knowledge-toolbar">
                <div>
                  <h2>Imported agent sessions</h2>
                  <p>
                    {agentConversations?.conversations.length ?? 0} conversations ·{' '}
                    {agentConversations?.sources.length ?? 0} folders · project match:{' '}
                    {project.name}
                  </p>
                </div>
                <div className="nexus-knowledge-toolbar-actions">
                  <button
                    className="nexus-project-detail-btn-primary"
                    disabled={agentConversationBusy}
                    onClick={() => void addAgentConversationFolder()}
                  >
                    Add watch folder
                  </button>
                  <button
                    disabled={agentConversationBusy || !(agentConversations?.sources.length ?? 0)}
                    onClick={() => void importAgentConversations()}
                  >
                    {agentConversationBusy ? 'Importing…' : 'Import now'}
                  </button>
                  <button
                    disabled={
                      agentConversationBusy ||
                      conversationReportPromptDirty ||
                      !(agentConversations?.conversations.length ?? 0)
                    }
                    onClick={() => void generateAgentConversationReport()}
                  >
                    {agentConversationBusy ? 'Working…' : 'Generate AI report'}
                  </button>
                </div>
              </div>
              <section className="nexus-conversation-prompt" aria-label="AI report prompt editor">
                <div className="nexus-conversation-prompt-heading">
                  <div>
                    <h3>Report system prompt</h3>
                    <p>
                      This prompt is sent as the system message to Nexus AI exactly as saved. The
                      imported session transcripts are sent separately as report evidence.
                    </p>
                  </div>
                  {conversationReportPromptDirty && <span>Unsaved changes</span>}
                  {!conversationReportPromptDirty && conversationReportPromptNotice && (
                    <span>{conversationReportPromptNotice}</span>
                  )}
                </div>
                <textarea
                  aria-label="AI report prompt"
                  value={conversationReportPromptDraft}
                  onChange={(event) => updateAgentConversationReportPrompt(event.target.value)}
                  disabled={conversationReportPromptSaving}
                  spellCheck
                />
                <div className="nexus-conversation-prompt-actions">
                  <small>
                    Write the system instructions you want Nexus AI to follow when generating the
                    report.
                  </small>
                  <button
                    className="nexus-project-detail-btn-primary"
                    disabled={
                      conversationReportPromptSaving ||
                      !conversationReportPromptDraft.trim() ||
                      !conversationReportPromptDirty
                    }
                    onClick={() => void saveAgentConversationReportPrompt()}
                  >
                    {conversationReportPromptSaving ? 'Saving…' : 'Save prompt'}
                  </button>
                </div>
              </section>
              <p className="nexus-knowledge-safety">
                Add a Codex or Claude sessions folder, then scan it from this screen. Codex files
                are matched to a registered Nexus project by their session working directory.
                Unmatched or ambiguous files are rejected and shown below; Nexus never guesses or
                modifies source files.
              </p>
              {agentConversationImportResult && (
                <div className="nexus-conversation-import-result" role="status">
                  <strong>Last scan:</strong> {agentConversationImportResult.scanned} scanned ·{' '}
                  {agentConversationImportResult.imported} imported ·{' '}
                  {agentConversationImportResult.skipped} rejected or skipped
                </div>
              )}
              {agentConversationError && (
                <pre className="nexus-project-tasks-error">{agentConversationError}</pre>
              )}
              <details className="nexus-knowledge-ignores" open>
                <summary>
                  Watched conversation folders ({agentConversations?.sources.length ?? 0})
                </summary>
                {agentConversations?.sources.length ? (
                  <ul>
                    {agentConversations.sources.map((source) => (
                      <li key={source.path}>
                        <span title={source.path}>
                          …{source.path.split(/[\\/]/).filter(Boolean).pop() || source.path}
                        </span>
                        <button
                          disabled={agentConversationBusy}
                          onClick={() => void removeAgentConversationFolder(source.path)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Add your Codex or Claude sessions folder to begin importing.</p>
                )}
              </details>
              <section className="nexus-conversation-files" aria-label="Imported session files">
                <div className="nexus-conversation-browser-heading">
                  <div>
                    <h3>Imported session files</h3>
                    <p>
                      Select a file to keep the browser compact while reviewing the imported set.
                    </p>
                  </div>
                  <span>{agentConversations?.conversations.length ?? 0} files</span>
                </div>
                <div
                  className="nexus-conversation-file-list"
                  role="listbox"
                  aria-label="Imported agent session files"
                >
                  {agentConversations?.conversations.map((conversation) => (
                    <button
                      type="button"
                      className={`nexus-conversation-file-item${
                        selectedAgentConversationId === conversation.id ? ' selected' : ''
                      }`}
                      key={conversation.id}
                      role="option"
                      aria-selected={selectedAgentConversationId === conversation.id}
                      onClick={() => setSelectedAgentConversationId(conversation.id)}
                      title={conversation.sourceFile}
                    >
                      <strong>{conversation.title}</strong>
                      <span>
                        {conversation.sourceFile.split(/[\\/]/).filter(Boolean).pop() ||
                          conversation.sourceFile}
                      </span>
                      <small>
                        {conversation.provider} · {conversation.messageCount} messages
                      </small>
                    </button>
                  ))}
                  {!agentConversations?.conversations.length && (
                    <p>No sessions imported yet. Select a folder, then use Import now.</p>
                  )}
                </div>
              </section>
              <section
                className="nexus-conversation-reports"
                aria-label="Conversation report history"
              >
                <div className="nexus-conversation-reports-heading">
                  <div>
                    <h3>Report history</h3>
                    <p>
                      Generate a report above, then annotate any report and send the note back to
                      the AI.
                    </p>
                  </div>
                  <span>{agentConversationNotice || `${reportHistory.length} saved`}</span>
                </div>
                <div className="nexus-conversation-report-browser">
                  <div
                    className="nexus-conversation-report-list"
                    role="listbox"
                    aria-label="Saved conversation reports"
                  >
                    {reportHistory.map(({ report }) => {
                      const reportId = report.reportId as string
                      return (
                        <button
                          type="button"
                          className={`nexus-conversation-report-item${
                            selectedReport?.reportId === reportId ? ' selected' : ''
                          }`}
                          key={reportId}
                          role="option"
                          aria-selected={selectedReport?.reportId === reportId}
                          onClick={() => setSelectedConversationReportId(reportId)}
                          onContextMenu={(event) => {
                            event.preventDefault()
                            setSelectedConversationReportId(reportId)
                            setConversationReportContextMenu({
                              reportId,
                              x: event.clientX,
                              y: event.clientY
                            })
                          }}
                        >
                          <strong>{format(new Date(report.generatedAt), 'PPpp')}</strong>
                          <span>
                            {report.provider} · {report.model}
                          </span>
                          <small>{report.summary.replace(/\s+/g, ' ').slice(0, 120)}</small>
                        </button>
                      )
                    })}
                    {!reportHistory.length && <p>No saved reports yet.</p>}
                  </div>
                  {selectedReport ? (
                    <article className="nexus-conversation-report">
                      <header>
                        <div>
                          <h3>AI report</h3>
                          <small>{format(new Date(selectedReport.generatedAt), 'PPpp')}</small>
                        </div>
                        <span>
                          {selectedReport.provider} · {selectedReport.model}
                        </span>
                      </header>
                      <p>{selectedReport.summary}</p>
                      {(
                        [
                          ['Decisions', selectedReport.decisions],
                          ['Open questions', selectedReport.openQuestions],
                          ['Suggested tasks', selectedReport.suggestedTasks],
                          ['Warnings', selectedReport.warnings]
                        ] as [string, string[]][]
                      ).map(([label, items]) =>
                        items.length ? (
                          <div key={label}>
                            <h4>{label}</h4>
                            <ul>
                              {items.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null
                      )}
                      {selectedReportAnnotations.map((annotation) => (
                        <div className="nexus-conversation-annotation" key={annotation.id}>
                          <strong>Annotation</strong>
                          <p>{annotation.text}</p>
                          {annotation.aiResponse && (
                            <div>
                              <strong>AI response</strong>
                              <p>{annotation.aiResponse}</p>
                            </div>
                          )}
                        </div>
                      ))}
                      {selectedReport.reportId && (
                        <div className="nexus-conversation-annotation-compose">
                          <label htmlFor={`conversation-annotation-${selectedReport.reportId}`}>
                            Add an annotation for the AI
                          </label>
                          <textarea
                            ref={conversationReportAnnotationInputRef}
                            id={`conversation-annotation-${selectedReport.reportId}`}
                            value={
                              conversationReportAnnotationDrafts[selectedReport.reportId] || ''
                            }
                            onChange={(event) =>
                              setConversationReportAnnotationDrafts((current) => ({
                                ...current,
                                [selectedReport.reportId as string]: event.target.value
                              }))
                            }
                            placeholder="Correct a detail, ask a follow-up, or add context…"
                          />
                          <button
                            className="nexus-project-detail-btn-primary"
                            disabled={conversationReportAnnotationBusy === selectedReport.reportId}
                            onClick={() =>
                              void annotateAgentConversationReport(
                                selectedReport.reportId as string
                              )
                            }
                          >
                            {conversationReportAnnotationBusy === selectedReport.reportId
                              ? 'Sending…'
                              : 'Send annotation to AI'}
                          </button>
                        </div>
                      )}
                    </article>
                  ) : agentConversations?.latestReport ? (
                    <article className="nexus-conversation-report">
                      <h3>Latest report</h3>
                      <p>{agentConversations.latestReport.summary}</p>
                      <p className="nexus-knowledge-safety">
                        This report predates report history. Generate a new report to enable
                        annotations.
                      </p>
                    </article>
                  ) : (
                    <p className="nexus-conversation-report-empty">
                      Select a saved report to view it here.
                    </p>
                  )}
                </div>
              </section>
            </div>
          )}

          {ignoreKnowledgeTarget && (
            <div
              className="nexus-project-detail-modal-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !knowledgeBusy)
                  setIgnoreKnowledgeTarget(null)
              }}
            >
              <div
                className="nexus-project-detail-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ignore-knowledge-title"
              >
                <h2 id="ignore-knowledge-title">Ignore this file?</h2>
                <p>
                  <strong>{ignoreKnowledgeTarget.relativePath}</strong> will be removed from
                  Knowledge and skipped by every future scan. The source file will not be changed or
                  deleted.
                </p>
                <p>You can restore it later from the ignored-files list.</p>
                <div className="nexus-project-detail-modal-actions">
                  <button disabled={knowledgeBusy} onClick={() => setIgnoreKnowledgeTarget(null)}>
                    Cancel
                  </button>
                  <button
                    disabled={knowledgeBusy}
                    className="nexus-harness-danger"
                    onClick={() => void confirmIgnoreKnowledge()}
                  >
                    {knowledgeBusy ? 'Ignoring...' : 'Ignore forever'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {showClearKnowledgeConfirm && (
            <div
              className="nexus-project-detail-modal-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !knowledgeBusy)
                  setShowClearKnowledgeConfirm(false)
              }}
            >
              <div
                className="nexus-project-detail-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="clear-knowledge-title"
              >
                <h2 id="clear-knowledge-title">Reset document tracking?</h2>
                <p>
                  This clears all indexed documents, review statuses and feedback, ignored-file
                  records, and watched folders for this project.
                </p>
                <p>Your source files and all other Nexus project data are unchanged.</p>
                <div className="nexus-project-detail-modal-actions">
                  <button
                    disabled={knowledgeBusy}
                    onClick={() => setShowClearKnowledgeConfirm(false)}
                  >
                    Cancel
                  </button>
                  <button
                    disabled={knowledgeBusy}
                    className="nexus-harness-danger"
                    onClick={() => void clearProjectKnowledge()}
                  >
                    {knowledgeBusy ? 'Resetting...' : 'Reset tracking'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'agents' && (
            <div className="nexus-project-detail-card nexus-project-tasks">
              <details className="nexus-agent-task-creation">
                <summary>Add or generate project tasks</summary>
                <section
                  className="nexus-next-tasks-launch"
                  aria-label="Nexus AI next task planner"
                >
                  <div>
                    <span className="nexus-project-task-kicker">NEXUS AI PLANNER</span>
                    <h2>Draft the next five tasks</h2>
                    <p>
                      Uses this project's Nexus planning, activity, Git, and agent-event database
                      records. Review and edit everything before any project work is created.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="nexus-project-detail-btn-primary"
                    disabled={nextTasksBusy}
                    onClick={() => void generateNextTasks()}
                  >
                    {nextTasksBusy && !nextTasksDraft
                      ? 'Reading database...'
                      : 'Draft next 5 tasks'}
                  </button>
                </section>
                {nextTasksError && !nextTasksDraft && (
                  <div className="nexus-project-tasks-error" role="alert">
                    {nextTasksError}
                  </div>
                )}
                <section className="nexus-project-task-create" aria-label="Create project task">
                  <div>
                    <span className="nexus-project-task-kicker">QUICK ADD</span>
                    <h2>Add project work</h2>
                  </div>
                  <input
                    value={planningTaskTitle}
                    onChange={(event) => setPlanningTaskTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void createPlanningTask()
                    }}
                    placeholder="What needs to be done?"
                    aria-label="Project task title"
                  />
                  <select
                    aria-label="New project task status"
                    value={planningTaskStatus}
                    onChange={(event) =>
                      setPlanningTaskStatus(event.target.value as PlanningWorkItemStatus)
                    }
                  >
                    {PROJECT_TASK_STATUSES.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="New project task priority"
                    value={planningTaskPriority}
                    onChange={(event) =>
                      setPlanningTaskPriority(event.target.value as PlanningPriority)
                    }
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                  <select
                    aria-label="New project task milestone"
                    value={planningTaskMilestoneId}
                    onChange={(event) => setPlanningTaskMilestoneId(event.target.value)}
                  >
                    <option value="">No milestone</option>
                    {planningMilestones.map((milestone) => (
                      <option key={milestone.id} value={milestone.id}>
                        {milestone.name}
                      </option>
                    ))}
                  </select>
                  <label className="nexus-auto-queue-toggle">
                    <input
                      type="checkbox"
                      checked={planningTaskAutoQueue}
                      onChange={(event) => setPlanningTaskAutoQueue(event.target.checked)}
                    />
                    Continue current agent automatically
                  </label>
                  <button
                    type="button"
                    className="nexus-project-detail-btn-primary"
                    disabled={planningTaskBusy || !planningTaskTitle.trim()}
                    onClick={() => void createPlanningTask()}
                  >
                    Add task
                  </button>
                </section>
              </details>

              {planningTaskError && (
                <div className="nexus-project-tasks-error" role="alert">
                  {planningTaskError}
                </div>
              )}

              <div className="nexus-project-task-summary">
                {PROJECT_TASK_STATUSES.map((status) => (
                  <button
                    type="button"
                    key={status.value}
                    className={planningTaskFilter === status.value ? 'active' : ''}
                    onClick={() =>
                      setPlanningTaskFilter((current) =>
                        current === status.value ? 'all' : status.value
                      )
                    }
                  >
                    <strong>{planningTasksByStatus.get(status.value) ?? 0}</strong>
                    <span>{status.label}</span>
                  </button>
                ))}
              </div>

              <div className="nexus-project-task-toolbar">
                <input
                  value={planningTaskQuery}
                  onChange={(event) => setPlanningTaskQuery(event.target.value)}
                  placeholder="Search title, description, or label"
                  aria-label="Search project tasks"
                />
                <span>
                  {filteredPlanningTasks.length} of {planningWorkItems.length} tasks
                </span>
                {planningTaskFilter === 'backlog' && (
                  <button
                    type="button"
                    className="nexus-project-task-queue-all"
                    disabled={planningTaskBusy || eligibleBacklogTasks.length === 0}
                    title={
                      blockedBacklogTaskCount
                        ? `${blockedBacklogTaskCount} task(s) have incomplete dependencies and will remain in backlog`
                        : 'Move all displayed backlog tasks to Ready and queue them for agents'
                    }
                    onClick={() => void queueBacklogTasks(filteredPlanningTasks)}
                  >
                    {planningTaskBusy
                      ? 'Queueing…'
                      : `Queue ${eligibleBacklogTasks.length} backlog ${eligibleBacklogTasks.length === 1 ? 'task' : 'tasks'}`}
                  </button>
                )}
                {(planningTaskQuery || planningTaskFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlanningTaskQuery('')
                      setPlanningTaskFilter('all')
                    }}
                  >
                    Clear
                  </button>
                )}
                <button type="button" onClick={() => navigate(`/planning?project=${project.id}`)}>
                  Open full planner
                </button>
              </div>
              {planningTaskNotice && (
                <p className="nexus-project-task-notice" role="status">
                  {planningTaskNotice}
                </p>
              )}

              <div className="nexus-project-task-list" aria-label="Project task list">
                {filteredPlanningTasks.map((task) => {
                  const status = projectedPlanningTaskStatus(task)
                  const milestone = planningMilestones.find(
                    (candidate) => candidate.id === task.milestoneId
                  )
                  const dependenciesComplete = task.dependencyIds.every((dependencyId) => {
                    const dependency = planningWorkItems.find(
                      (candidate) => candidate.id === dependencyId
                    )
                    return dependency ? projectedPlanningTaskStatus(dependency) === 'done' : false
                  })
                  return (
                    <article
                      key={task.id}
                      className={`nexus-project-task nexus-project-task--${status}`}
                      onContextMenu={(event) => {
                        event.preventDefault()
                        setAgentTaskMenu({
                          kind: 'planning',
                          id: task.id,
                          x: event.clientX,
                          y: event.clientY
                        })
                      }}
                    >
                      <button
                        type="button"
                        className="nexus-project-task-main"
                        onClick={() => openPlanningTask(task)}
                      >
                        <span
                          className={`nexus-project-task-status nexus-project-task-status--${status}`}
                        >
                          {
                            PROJECT_TASK_STATUSES.find((candidate) => candidate.value === status)
                              ?.label
                          }
                        </span>
                        <span className="nexus-project-task-copy">
                          <strong>{task.title}</strong>
                          {task.description && <small>{task.description}</small>}
                          <span>
                            {task.priority} priority
                            {task.autoQueue ? ' · auto-continue' : ''}
                            {milestone ? ` · ${milestone.name}` : ''}
                            {task.dependencyIds.length > 0
                              ? ` · ${task.dependencyIds.length} dependencies`
                              : ''}
                          </span>
                        </span>
                      </button>
                      <div className="nexus-project-task-actions">
                        <div className="nexus-agent-task-glyphs">
                          {status === 'backlog' && !task.linkedHarnessTaskId && (
                            <button
                              title="Mark ready"
                              aria-label={`Mark ${task.title} ready`}
                              onClick={() => void updatePlanningTask(task, { status: 'ready' })}
                            >
                              ✓
                            </button>
                          )}
                          <button
                            title="Edit task"
                            aria-label={`Edit ${task.title}`}
                            onClick={() => openPlanningTask(task)}
                          >
                            ✎
                          </button>
                          {task.status === 'ready' &&
                            !task.linkedHarnessTaskId &&
                            dependenciesComplete && (
                              <button
                                title="Queue for agent"
                                aria-label={`Queue ${task.title}`}
                                onClick={() => void queuePlanningTask(task)}
                              >
                                ▶
                              </button>
                            )}
                          {hasAvailableHandoff(task) && (
                            <button
                              title="Copy prompt and token"
                              aria-label={`Copy agent handoff for ${task.title}`}
                              onClick={() => void copyPlanningTaskHandoff(task)}
                            >
                              ⧉
                            </button>
                          )}
                          <button
                            title="More actions"
                            aria-label={`More actions for ${task.title}`}
                            onClick={(event) => {
                              const rect = event.currentTarget.getBoundingClientRect()
                              setAgentTaskMenu({
                                kind: 'planning',
                                id: task.id,
                                x: rect.right,
                                y: rect.bottom
                              })
                            }}
                          >
                            ⋯
                          </button>
                          {canDeletePlanningTask(task) && (
                            <button
                              className="danger"
                              title="Delete task"
                              aria-label={`Delete ${task.title}`}
                              onClick={() => void deletePlanningTask(task)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <select
                          aria-label={`Project task status ${task.title}`}
                          value={status}
                          disabled={planningTaskBusy || task.linkedHarnessTaskId !== null}
                          onChange={(event) =>
                            void updatePlanningTask(task, {
                              status: event.target.value as PlanningWorkItemStatus
                            })
                          }
                        >
                          {PROJECT_TASK_STATUSES.map((candidate) => (
                            <option key={candidate.value} value={candidate.value}>
                              {candidate.label}
                            </option>
                          ))}
                        </select>
                        {task.status === 'ready' && !task.linkedHarnessTaskId && (
                          <button
                            type="button"
                            disabled={planningTaskBusy || !dependenciesComplete}
                            title={
                              dependenciesComplete
                                ? 'Create one linked harness task'
                                : 'Complete dependencies before queuing'
                            }
                            onClick={() => void queuePlanningTask(task)}
                          >
                            Queue for agent
                          </button>
                        )}
                        {task.linkedHarnessTaskId && (
                          <>
                            {status === 'review' && (
                              <button
                                type="button"
                                onClick={() => reviewWorkspaceForTask(task)}
                                title="Review the finished agent workspace, then merge or discard it"
                              >
                                Review workspace
                              </button>
                            )}
                            <span className="nexus-project-task-linked">Linked to execution</span>
                          </>
                        )}
                      </div>
                    </article>
                  )
                })}
                {filteredPlanningTasks.length === 0 && (
                  <div className="nexus-project-tasks-empty">
                    {planningWorkItems.length === 0
                      ? 'No project tasks yet. Add the first one above.'
                      : 'No tasks match the current filters.'}
                  </div>
                )}
              </div>

              {selectedPlanningTask && (
                <div className="nexus-project-task-editor-backdrop" role="presentation">
                  <section
                    className="nexus-project-task-editor"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="project-task-editor-title"
                  >
                    <header>
                      <div>
                        <span className="nexus-project-task-kicker">PROJECT TASK</span>
                        <h2 id="project-task-editor-title">Edit task</h2>
                      </div>
                      <button
                        type="button"
                        aria-label="Close project task editor"
                        disabled={planningTaskBusy}
                        onClick={() => setSelectedPlanningTaskId(null)}
                      >
                        ×
                      </button>
                    </header>
                    <div className="nexus-project-task-editor-form">
                      <label>
                        Title
                        <input
                          value={planningTaskEditTitle}
                          onChange={(event) => setPlanningTaskEditTitle(event.target.value)}
                        />
                      </label>
                      <label>
                        Description
                        <textarea
                          rows={5}
                          value={planningTaskEditDescription}
                          onChange={(event) => setPlanningTaskEditDescription(event.target.value)}
                        />
                      </label>
                      <div>
                        <label>
                          Status
                          <select
                            value={planningTaskEditStatus}
                            disabled={selectedPlanningTask.linkedHarnessTaskId !== null}
                            onChange={(event) =>
                              setPlanningTaskEditStatus(
                                event.target.value as PlanningWorkItemStatus
                              )
                            }
                          >
                            {PROJECT_TASK_STATUSES.map((status) => (
                              <option key={status.value} value={status.value}>
                                {status.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Priority
                          <select
                            value={planningTaskEditPriority}
                            onChange={(event) =>
                              setPlanningTaskEditPriority(event.target.value as PlanningPriority)
                            }
                          >
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                            <option value="critical">Critical</option>
                          </select>
                        </label>
                      </div>
                      <label>
                        Milestone
                        <select
                          value={planningTaskEditMilestoneId}
                          onChange={(event) => setPlanningTaskEditMilestoneId(event.target.value)}
                        >
                          <option value="">No milestone</option>
                          {planningMilestones.map((milestone) => (
                            <option key={milestone.id} value={milestone.id}>
                              {milestone.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Acceptance criteria
                        <textarea
                          rows={5}
                          value={planningTaskEditCriteria}
                          onChange={(event) => setPlanningTaskEditCriteria(event.target.value)}
                          placeholder="One observable condition per line"
                        />
                      </label>
                      <label className="nexus-auto-queue-toggle">
                        <input
                          type="checkbox"
                          checked={planningTaskEditAutoQueue}
                          disabled={selectedPlanningTask.linkedHarnessTaskId !== null}
                          onChange={(event) => setPlanningTaskEditAutoQueue(event.target.checked)}
                        />
                        <span>
                          <strong>Auto-continue queue</strong>
                          <small>
                            When queued, the same agent may receive this next after reporting its
                            current task finished.
                          </small>
                        </span>
                      </label>
                    </div>
                    <footer>
                      <button
                        type="button"
                        disabled={planningTaskBusy}
                        onClick={() => setSelectedPlanningTaskId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="nexus-project-detail-btn-primary"
                        disabled={planningTaskBusy || !planningTaskEditTitle.trim()}
                        onClick={() => void savePlanningTask()}
                      >
                        {planningTaskBusy ? 'Saving…' : 'Save changes'}
                      </button>
                    </footer>
                  </section>
                </div>
              )}

              {nextTasksDraft && (
                <div className="nexus-project-task-editor-backdrop" role="presentation">
                  <section
                    className="nexus-ai-next-tasks-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="ai-next-tasks-title"
                  >
                    <header>
                      <div>
                        <span className="nexus-project-task-kicker">NEXUS AI / HUMAN REVIEW</span>
                        <h2 id="ai-next-tasks-title">Review the next five tasks</h2>
                        <p>
                          Edit, prioritize, assign, or reject each proposal. Approval creates
                          project work only - it does not queue or start an agent.
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Cancel AI next-task draft"
                        disabled={nextTasksBusy}
                        onClick={closeNextTasksDraft}
                      >
                        Close
                      </button>
                    </header>

                    <div className="nexus-ai-next-tasks-body">
                      <section className="nexus-ai-next-tasks-summary">
                        <div>
                          <strong>{nextTasksDraft.summary}</strong>
                          <span>
                            Generated {formatDistanceToNow(new Date(nextTasksDraft.generatedAt))}{' '}
                            ago with {nextTasksDraft.provider} / {nextTasksDraft.model}
                          </span>
                        </div>
                        <div
                          className="nexus-ai-next-tasks-evidence"
                          aria-label="Database evidence"
                        >
                          {[
                            ['Goals', nextTasksDraft.evidenceSummary.goals],
                            ['Milestones', nextTasksDraft.evidenceSummary.milestones],
                            ['Project tasks', nextTasksDraft.evidenceSummary.workItems],
                            ['File events', nextTasksDraft.evidenceSummary.watchEvents],
                            ['Git commits', nextTasksDraft.evidenceSummary.gitCommits],
                            ['Agent events', nextTasksDraft.evidenceSummary.harnessEvents]
                          ].map(([label, count]) => (
                            <span key={label}>
                              <strong>{count}</strong>
                              {label}
                            </span>
                          ))}
                        </div>
                        <small>
                          Database evidence is bounded to the most recent{' '}
                          {nextTasksDraft.evidenceSummary.windowDays} days for activity records.
                        </small>
                        {(nextTasksDraft.assumptions.length > 0 ||
                          nextTasksDraft.warnings.length > 0) && (
                          <details>
                            <summary>
                              Review caveats (
                              {nextTasksDraft.assumptions.length + nextTasksDraft.warnings.length})
                            </summary>
                            {nextTasksDraft.warnings.map((warning) => (
                              <p key={`warning-${warning}`}>Warning: {warning}</p>
                            ))}
                            {nextTasksDraft.assumptions.map((assumption) => (
                              <p key={`assumption-${assumption}`}>Assumption: {assumption}</p>
                            ))}
                          </details>
                        )}
                      </section>

                      {nextTasksError && (
                        <div className="nexus-project-tasks-error" role="alert">
                          {nextTasksError}
                        </div>
                      )}

                      <div className="nexus-ai-next-tasks-selection">
                        <span>
                          <strong>{nextTaskReviews.filter((item) => item.included).length}</strong>{' '}
                          of 5 selected
                        </span>
                        <button
                          type="button"
                          disabled={nextTasksBusy}
                          onClick={() =>
                            setNextTaskReviews((current) =>
                              current.map((item) => ({ ...item, included: false }))
                            )
                          }
                        >
                          Reject all
                        </button>
                        <button
                          type="button"
                          disabled={nextTasksBusy}
                          onClick={() =>
                            setNextTaskReviews((current) =>
                              current.map((item) => ({ ...item, included: true }))
                            )
                          }
                        >
                          Restore all
                        </button>
                      </div>

                      <div className="nexus-ai-next-tasks-list">
                        {nextTaskReviews.map((review) => {
                          const source = nextTasksDraft.suggestions[review.suggestionIndex]
                          return (
                            <article
                              key={review.suggestionIndex}
                              className={review.included ? '' : 'rejected'}
                            >
                              <header>
                                <span className="nexus-ai-next-task-number">
                                  {review.suggestionIndex + 1}
                                </span>
                                <div>
                                  <strong>
                                    {review.included ? 'Included in approval' : 'Rejected'}
                                  </strong>
                                  <small>{source.rationale || 'AI-proposed project work'}</small>
                                </div>
                                <button
                                  type="button"
                                  disabled={nextTasksBusy}
                                  onClick={() =>
                                    updateNextTaskReview(review.suggestionIndex, {
                                      included: !review.included
                                    })
                                  }
                                >
                                  {review.included ? 'Reject task' : 'Restore task'}
                                </button>
                              </header>
                              <div className="nexus-ai-next-task-fields">
                                <label className="wide">
                                  Task title
                                  <input
                                    value={review.title}
                                    disabled={nextTasksBusy || !review.included}
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        title: event.target.value
                                      })
                                    }
                                  />
                                </label>
                                <label>
                                  Priority
                                  <select
                                    value={review.priority}
                                    disabled={nextTasksBusy || !review.included}
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        priority: event.target.value as PlanningPriority
                                      })
                                    }
                                  >
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="critical">Critical</option>
                                  </select>
                                </label>
                                <label>
                                  Initial status
                                  <select
                                    value={review.status}
                                    disabled={nextTasksBusy || !review.included}
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        status: event.target.value as 'backlog' | 'ready'
                                      })
                                    }
                                  >
                                    <option value="backlog">Backlog</option>
                                    <option value="ready">Ready</option>
                                  </select>
                                </label>
                                <label>
                                  Milestone
                                  <select
                                    value={review.milestoneId}
                                    disabled={nextTasksBusy || !review.included}
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        milestoneId: event.target.value
                                      })
                                    }
                                  >
                                    <option value="">No milestone</option>
                                    {planningMilestones.map((milestone) => (
                                      <option key={milestone.id} value={milestone.id}>
                                        {milestone.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="wide">
                                  Description
                                  <textarea
                                    rows={4}
                                    value={review.description}
                                    disabled={nextTasksBusy || !review.included}
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        description: event.target.value
                                      })
                                    }
                                  />
                                </label>
                                <label className="wide">
                                  Acceptance criteria
                                  <textarea
                                    rows={3}
                                    value={review.acceptanceCriteria}
                                    disabled={nextTasksBusy || !review.included}
                                    placeholder="One observable condition per line"
                                    onChange={(event) =>
                                      updateNextTaskReview(review.suggestionIndex, {
                                        acceptanceCriteria: event.target.value
                                      })
                                    }
                                  />
                                </label>
                              </div>
                              {source.evidence.length > 0 && (
                                <details className="nexus-ai-next-task-evidence">
                                  <summary>Why Nexus suggested this</summary>
                                  <ul>
                                    {source.evidence.map((evidence) => (
                                      <li key={evidence}>{evidence}</li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                            </article>
                          )
                        })}
                      </div>
                    </div>

                    <footer>
                      <p>Rejected tasks are ignored. Nothing reaches the agent queue from here.</p>
                      <div>
                        <button
                          type="button"
                          disabled={nextTasksBusy}
                          onClick={closeNextTasksDraft}
                        >
                          Cancel draft
                        </button>
                        <button
                          type="button"
                          disabled={nextTasksBusy}
                          onClick={() => void generateNextTasks()}
                        >
                          {nextTasksBusy ? 'Generating...' : 'Regenerate 5'}
                        </button>
                        <button
                          type="button"
                          className="nexus-project-detail-btn-primary"
                          disabled={
                            nextTasksBusy ||
                            nextTaskReviews.every((item) => !item.included) ||
                            nextTaskReviews.some((item) => item.included && !item.title.trim())
                          }
                          onClick={() => void approveNextTasks()}
                        >
                          {nextTasksBusy
                            ? 'Approving...'
                            : `Approve ${nextTaskReviews.filter((item) => item.included).length} tasks`}
                        </button>
                      </div>
                    </footer>
                  </section>
                </div>
              )}
            </div>
          )}

          {activeTab === 'agents' &&
            (harnessState && harnessState.hasHarness ? (
              <div className="nexus-project-detail-card">
                <h2>Nexus Harness</h2>
                <p className="nexus-project-detail-harness-help">
                  This panel is a monitor, not a control. Agent sessions drive the harness directly
                  over the API below; Nexus records what happened and gives you emergency overrides
                  and a place to answer agent questions.
                </p>
                {harnessError && (
                  <p className="nexus-project-detail-harness-error">{harnessError}</p>
                )}

                <section className="nexus-private-workspace" aria-label="Private Nexus workspace">
                  <header>
                    <div>
                      <span className="nexus-private-workspace-eyebrow">Workspace boundary</span>
                      <h3>Nexus owns agent Git work</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshWorkspaceComparison()}
                      disabled={workspaceComparisonBusy}
                    >
                      {workspaceComparisonBusy ? 'Checking origin…' : 'Refresh origin'}
                    </button>
                  </header>
                  <div className="nexus-private-workspace-flow">
                    <div>
                      <strong>Your checkout</strong>
                      <span>Read-only to Nexus</span>
                    </div>
                    <i aria-hidden="true">→</i>
                    <div>
                      <strong>Private Nexus control</strong>
                      <span>{workspaceComparison?.controlBranch ?? 'Created on first use'}</span>
                    </div>
                    <i aria-hidden="true">→</i>
                    <div>
                      <strong>Agent sessions</strong>
                      <span>Own branches · no origin remote</span>
                    </div>
                  </div>
                  <div className="nexus-private-workspace-summary">
                    {workspaceComparison?.available ? (
                      <>
                        <strong className={`is-${workspaceComparison.relationship}`}>
                          {workspaceComparison.relationship}
                        </strong>
                        <span>origin/{workspaceComparison.originBranch}</span>
                        <span>{workspaceComparison.ahead} ahead</span>
                        <span>{workspaceComparison.behind} behind</span>
                        <span>{workspaceComparison.changedFiles} changed files</span>
                        <span>
                          Equal{' '}
                          {workspaceComparison.lastEqualAt
                            ? formatDistanceToNow(new Date(workspaceComparison.lastEqualAt), {
                                addSuffix: true
                              })
                            : 'not yet observed'}
                        </span>
                      </>
                    ) : (
                      <span>
                        Origin comparison unavailable:{' '}
                        {workspaceComparison?.message ?? 'not checked yet'}
                      </span>
                    )}
                  </div>
                  {workspaceComparison && !workspaceComparison.agentStartAllowed && (
                    <div className="nexus-private-workspace-warning">
                      <strong>Agents paused: workspace is not fresh</strong>
                      <span>{workspaceComparison.agentStartMessage}</span>
                      {!workspaceComparison.humanWorkingTreeDirty &&
                        ['human-ahead', 'diverged'].includes(
                          workspaceComparison.humanRelationship
                        ) && (
                          <button
                            type="button"
                            disabled={workspaceComparisonBusy}
                            onClick={() => void importHumanCheckoutIntoControl()}
                          >
                            Import committed human work
                          </button>
                        )}
                    </div>
                  )}
                  {workspaceComparison?.relationship === 'ahead' &&
                    workspaceComparison.ahead === 1 &&
                    workspaceComparison.behind === 0 &&
                    workspaceComparison.changedFiles === 0 &&
                    workspaceComparison.humanRelationship === 'control-ahead' && (
                      <div className="nexus-private-workspace-warning">
                        <strong>Private control has a redundant import commit</strong>
                        <span>
                          Its files already match your checkout. Aligning it makes the control
                          branch point at the latest commit exactly.
                        </span>
                        <button
                          type="button"
                          disabled={workspaceComparisonBusy}
                          onClick={() => void importHumanCheckoutIntoControl()}
                        >
                          Align private control
                        </button>
                      </div>
                    )}
                  {workspaceComparison?.controlPath && (
                    <footer>
                      <code title={workspaceComparison.controlPath}>
                        {workspaceComparison.controlPath}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          openCodeWorkspace({
                            label: 'Nexus private control',
                            path: workspaceComparison.controlPath!
                          })
                        }
                      >
                        Open private control
                      </button>
                    </footer>
                  )}
                </section>

                <details
                  className="nexus-project-detail-agent-section nexus-agent-launch-disclosure"
                  open={startedSessionPrompt ? true : undefined}
                >
                  <summary>Start an isolated agent workspace</summary>
                  <p
                    className="nexus-project-detail-harness-help"
                    style={{ margin: '-4px 0 10px' }}
                  >
                    Starts only the next pending task; Nexus will not launch an idle agent. One
                    click: registers the session, switches to the Code tab already pointed at a
                    fresh, isolated worktree/branch labeled Low integrity (Windows only), and
                    prepares a ready-to-paste prompt with a token that belongs to this session
                    alone. Paste it into a brand-new agent session — nothing to name or describe
                    first.
                  </p>
                  <div className="nexus-harness-form">
                    <button
                      type="button"
                      disabled={
                        harnessBusy ||
                        workspaceSlotsFull ||
                        !harnessState.taskQueue.some(
                          (task) => task.status === 'pending' && !task.reservedBy
                        )
                      }
                      onClick={startSandboxedSession}
                    >
                      Start next queued task
                    </button>
                  </div>
                  {workspaceSlotsFull && (
                    <p className="nexus-project-detail-harness-help">
                      {workspaceCapacity.used}/{workspaceCapacity.maximum} workspaces are awaiting
                      review. Merge or discard a completed workspace below before starting another
                      task.
                    </p>
                  )}
                  {startedSessionPrompt && (
                    <div className="nexus-harness-connect">
                      <pre className="nexus-project-detail-session-prompt">
                        {startedSessionPrompt}
                      </pre>
                      <button
                        type="button"
                        onClick={async () => {
                          const copied = await window.nexusAPI.copyText(startedSessionPrompt)
                          if (!copied.ok) {
                            setHarnessError(copied.error)
                            return
                          }
                          setStartedSessionPromptCopied(true)
                          setTimeout(() => setStartedSessionPromptCopied(false), 2000)
                        }}
                      >
                        {startedSessionPromptCopied ? 'Copied' : 'Copy prompt'}
                      </button>
                    </div>
                  )}
                </details>

                <section
                  className="nexus-project-detail-agent-section nexus-execution-queue"
                  aria-label="Agent execution queue"
                >
                  <header className="nexus-execution-queue-header">
                    <div>
                      <span className="nexus-project-task-kicker">AGENT EXECUTION</span>
                      <h3>Task Queue</h3>
                      <p>
                        Work agents can claim now. Use project tasks above for planning, then queue
                        Ready work here when it is ready to execute.
                      </p>
                    </div>
                    <span className="nexus-execution-queue-total">
                      <strong>{harnessState.taskQueue.length}</strong>
                      {harnessState.taskQueue.length === 1 ? ' task' : ' tasks'}
                    </span>
                  </header>

                  <div className="nexus-execution-queue-stats" aria-label="Execution task status">
                    {HARNESS_TASK_FILTERS.map((filter) => (
                      <button
                        type="button"
                        key={filter.value}
                        className={harnessTaskFilter === filter.value ? 'active' : ''}
                        aria-pressed={harnessTaskFilter === filter.value}
                        onClick={() => setHarnessTaskFilter(filter.value)}
                      >
                        <strong>{harnessTaskCounts.get(filter.value) ?? 0}</strong>
                        <span>{filter.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="nexus-execution-queue-toolbar">
                    <input
                      value={harnessTaskQuery}
                      onChange={(event) => setHarnessTaskQuery(event.target.value)}
                      placeholder="Search execution tasks"
                      aria-label="Search execution tasks"
                    />
                    <select
                      value={harnessTaskPriorityFilter}
                      onChange={(event) =>
                        setHarnessTaskPriorityFilter(event.target.value as PlanningPriority | 'all')
                      }
                      aria-label="Filter execution tasks by priority"
                    >
                      <option value="all">All priorities</option>
                      <option value="critical">Critical</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    <span>
                      Showing {filteredHarnessTasks.length} of {harnessState.taskQueue.length}
                    </span>
                    <button
                      type="button"
                      disabled={harnessBusy || runnableHarnessTasks.length < 2}
                      onClick={() => void sortHarnessQueueByPriority()}
                    >
                      Sort queue by priority
                    </button>
                    {/** Reset only view filters; task order and priority are durable queue data. */}
                    {(harnessTaskQuery ||
                      harnessTaskFilter !== 'all' ||
                      harnessTaskPriorityFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setHarnessTaskQuery('')
                          setHarnessTaskFilter('all')
                          setHarnessTaskPriorityFilter('all')
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>

                  {filteredHarnessTasks.length > 0 ? (
                    <ol className="nexus-execution-task-list" aria-label="Execution task list">
                      {filteredHarnessTasks.map((task) => {
                        const stage = getHarnessTaskStage(task)
                        const linkedWork = planningWorkItems.find(
                          (item) =>
                            item.linkedHarnessTaskId === task.id ||
                            item.id === task.planningWorkItemId
                        )
                        const linkedMilestone = linkedWork
                          ? planningMilestones.find(
                              (milestone) => milestone.id === linkedWork.milestoneId
                            )
                          : null
                        const session = [...harnessState.activeSessions, ...reviewSessions].find(
                          (candidate) =>
                            candidate.id === task.claimedBy || candidate.id === task.reservedBy
                        )
                        const queuePosition = runnableHarnessTasks.findIndex(
                          (candidate) => candidate.id === task.id
                        )
                        return (
                          <li
                            key={task.id}
                            className={`nexus-execution-task nexus-execution-task--${stage}${draggedHarnessTaskId === task.id ? ' nexus-execution-task--dragging' : ''}`}
                            draggable={stage === 'queued' && !harnessBusy}
                            onContextMenu={(event) => {
                              event.preventDefault()
                              setAgentTaskMenu({
                                kind: 'execution',
                                id: task.id,
                                x: event.clientX,
                                y: event.clientY
                              })
                            }}
                            onDragStart={(event) => {
                              if (stage !== 'queued') return
                              setDraggedHarnessTaskId(task.id)
                              event.dataTransfer.effectAllowed = 'move'
                              event.dataTransfer.setData('text/plain', task.id)
                            }}
                            onDragOver={(event) => {
                              if (stage === 'queued' && draggedHarnessTaskId) {
                                event.preventDefault()
                                event.dataTransfer.dropEffect = 'move'
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault()
                              const sourceTaskId =
                                draggedHarnessTaskId || event.dataTransfer.getData('text/plain')
                              if (sourceTaskId && stage === 'queued') {
                                void moveHarnessTask(sourceTaskId, task.id)
                              }
                            }}
                            onDragEnd={() => setDraggedHarnessTaskId(null)}
                          >
                            <div className="nexus-execution-task-heading">
                              {stage === 'queued' && (
                                <span
                                  className="nexus-execution-task-drag-handle"
                                  title="Drag to reorder queued work"
                                  aria-hidden="true"
                                >
                                  ⋮⋮
                                </span>
                              )}
                              <span
                                className={`nexus-execution-task-state nexus-execution-task-state--${stage}`}
                              >
                                {stage === 'queued'
                                  ? queuePosition === 0
                                    ? 'Next to start'
                                    : `Queued #${queuePosition + 1}`
                                  : stage === 'starting'
                                    ? 'Starting'
                                    : stage === 'claimed'
                                      ? 'In progress'
                                      : stage === 'complete'
                                        ? 'Complete'
                                        : 'Cancelled'}
                              </span>
                              <div>
                                <h4>{task.title}</h4>
                                {task.autoContinue && (
                                  <span className="nexus-auto-queue-badge">↻ Auto-continue</span>
                                )}
                                <p>{task.details || 'No execution details were provided.'}</p>
                              </div>
                            </div>

                            <div className="nexus-execution-task-context">
                              {linkedWork ? (
                                <button type="button" onClick={() => openPlanningTask(linkedWork)}>
                                  {stage === 'cancelled'
                                    ? 'Returned to project planning'
                                    : 'Linked project task'}
                                  {linkedMilestone ? ` · ${linkedMilestone.name}` : ''}
                                </button>
                              ) : (
                                <span>One-off execution task</span>
                              )}
                              <label className="nexus-execution-task-priority">
                                Priority
                                <select
                                  value={linkedWork?.priority ?? task.priority}
                                  aria-label={`Priority for ${task.title}`}
                                  disabled={harnessBusy || stage === 'cancelled'}
                                  onChange={(event) =>
                                    void changeHarnessTaskPriority(
                                      task,
                                      event.target.value as PlanningPriority
                                    )
                                  }
                                >
                                  <option value="critical">Critical</option>
                                  <option value="high">High</option>
                                  <option value="medium">Medium</option>
                                  <option value="low">Low</option>
                                </select>
                                {linkedWork && stage !== 'cancelled' && (
                                  <small>Synced with project task</small>
                                )}
                              </label>
                              {stage === 'starting' && (
                                <span>
                                  {session?.title || 'Agent session'} is waiting to connect
                                </span>
                              )}
                              {stage === 'claimed' && (
                                <span>{session?.title || 'Agent session'} owns this task</span>
                              )}
                              {stage === 'complete' && task.claimedBy && (
                                <span>Completed by {session?.title || 'agent session'}</span>
                              )}
                            </div>

                            <div className="nexus-execution-task-actions">
                              <div className="nexus-agent-task-glyphs">
                                {stage === 'queued' && queuePosition === 0 && (
                                  <button
                                    title="Start task"
                                    aria-label={`Start ${task.title}`}
                                    disabled={harnessBusy || workspaceSlotsFull}
                                    onClick={startSandboxedSession}
                                  >
                                    ▶
                                  </button>
                                )}
                                {linkedWork && stage === 'queued' && (
                                  <button
                                    title="Copy prompt and token"
                                    aria-label={`Copy handoff for ${task.title}`}
                                    onClick={() => void copyPlanningTaskHandoff(linkedWork)}
                                  >
                                    ⧉
                                  </button>
                                )}
                                {stage === 'queued' && (
                                  <button
                                    title={
                                      task.autoContinue
                                        ? 'Disable auto-continue'
                                        : 'Enable auto-continue'
                                    }
                                    aria-label={`Toggle auto-continue for ${task.title}`}
                                    onClick={() => void toggleHarnessTaskAutoContinue(task)}
                                  >
                                    ↻
                                  </button>
                                )}
                                <button
                                  title="More actions"
                                  aria-label={`More actions for ${task.title}`}
                                  onClick={(event) => {
                                    const rect = event.currentTarget.getBoundingClientRect()
                                    setAgentTaskMenu({
                                      kind: 'execution',
                                      id: task.id,
                                      x: rect.right,
                                      y: rect.bottom
                                    })
                                  }}
                                >
                                  ⋯
                                </button>
                                {stage === 'queued' && (
                                  <button
                                    className="danger"
                                    title="Cancel task"
                                    aria-label={`Cancel ${task.title}`}
                                    onClick={() => void cancelHarnessTask(task)}
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                              {stage === 'queued' && (
                                <div className="nexus-execution-task-order-actions">
                                  <button
                                    type="button"
                                    aria-label={`Move ${task.title} earlier`}
                                    title="Move earlier"
                                    disabled={harnessBusy || queuePosition === 0}
                                    onClick={() => void nudgeHarnessTask(task.id, -1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Move ${task.title} later`}
                                    title="Move later"
                                    disabled={
                                      harnessBusy ||
                                      queuePosition === runnableHarnessTasks.length - 1
                                    }
                                    onClick={() => void nudgeHarnessTask(task.id, 1)}
                                  >
                                    ↓
                                  </button>
                                </div>
                              )}
                              {stage === 'queued' && queuePosition === 0 && (
                                <button
                                  type="button"
                                  disabled={harnessBusy || workspaceSlotsFull}
                                  title={
                                    workspaceSlotsFull
                                      ? 'Review a completed workspace before starting another task.'
                                      : 'Creates a new agent session for this task.'
                                  }
                                  onClick={startSandboxedSession}
                                >
                                  Start this task
                                </button>
                              )}
                              {stage === 'queued' && queuePosition > 0 && (
                                <span>
                                  {queuePosition} task{queuePosition === 1 ? '' : 's'} ahead
                                </span>
                              )}
                              {stage === 'queued' && (
                                <button
                                  type="button"
                                  className="nexus-execution-task-cancel"
                                  disabled={harnessBusy}
                                  onClick={() => void cancelHarnessTask(task)}
                                >
                                  Cancel task
                                </button>
                              )}
                              {stage === 'starting' && (
                                <>
                                  <span>Waiting for first agent connection</span>
                                  {session && (
                                    <button
                                      type="button"
                                      onClick={() => void resumeSessionPrompt(session, task)}
                                    >
                                      Show prompt again
                                    </button>
                                  )}
                                </>
                              )}
                              {(stage === 'starting' || stage === 'claimed') && (
                                <button
                                  type="button"
                                  disabled={harnessBusy}
                                  className="nexus-harness-danger"
                                  onClick={() => {
                                    if (
                                      !confirm(
                                        `Force-release task "${task.title}"? Use this only if its agent is stuck or gone.`
                                      )
                                    )
                                      return
                                    runHarnessAction(() =>
                                      window.nexusAPI.forceReleaseHarnessTask(id!, task.id)
                                    )
                                  }}
                                >
                                  Force release
                                </button>
                              )}
                              {stage === 'complete' && session?.workspace && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    document
                                      .getElementById(`harness-session-${session.id}`)
                                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                                  }}
                                >
                                  Review workspace
                                </button>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ol>
                  ) : (
                    <div className="nexus-execution-queue-empty">
                      {harnessState.taskQueue.length === 0
                        ? 'The execution queue is empty. Queue a Ready project task above or add a one-off task below.'
                        : 'No execution tasks match the current filters.'}
                    </div>
                  )}

                  <details className="nexus-execution-task-add">
                    <summary>Queue a one-off execution task</summary>
                    <p>
                      For unplanned work only. Project work should be created and prioritized in the
                      task manager above.
                    </p>
                    <div className="nexus-harness-form">
                      <input
                        value={taskTitle}
                        onChange={(event) => setTaskTitle(event.target.value)}
                        placeholder="Execution task title"
                        aria-label="Execution task title"
                      />
                      <textarea
                        rows={2}
                        value={taskDetails}
                        onChange={(event) => setTaskDetails(event.target.value)}
                        placeholder="Scope, constraints, and expected result"
                        aria-label="Execution task details"
                      />
                      <select
                        value={taskPriority}
                        onChange={(event) =>
                          setTaskPriority(event.target.value as PlanningPriority)
                        }
                        aria-label="Execution task priority"
                      >
                        <option value="critical">Critical priority</option>
                        <option value="high">High priority</option>
                        <option value="medium">Medium priority</option>
                        <option value="low">Low priority</option>
                      </select>
                      <button
                        type="button"
                        disabled={harnessBusy || !taskTitle.trim()}
                        onClick={async () => {
                          const ok = await runHarnessAction(() =>
                            window.nexusAPI.addHarnessTask(
                              id!,
                              taskTitle,
                              taskDetails,
                              taskPriority
                            )
                          )
                          if (ok) {
                            setTaskTitle('')
                            setTaskDetails('')
                            setTaskPriority('medium')
                          }
                        }}
                      >
                        Add to queue
                      </button>
                    </div>
                  </details>
                </section>

                <details className="nexus-project-detail-agent-section">
                  <summary style={{ cursor: 'pointer' }}>
                    <h3 style={{ display: 'inline' }}>Agent commit gate</h3>
                  </summary>
                  <p className="nexus-project-detail-harness-help" style={{ margin: '10px 0' }}>
                    These rules run as a pre-commit hook only inside Nexus agent workspaces. A
                    rejected commit tells the agent which rule failed and what to fix. Changes take
                    effect for active sessions on their next commit.
                  </p>
                  <textarea
                    className="nexus-harness-commit-rules"
                    rows={14}
                    value={commitRulesDraft}
                    spellCheck={false}
                    aria-label="Agent commit rules JSON"
                    onChange={(event) => {
                      setCommitRulesDraft(event.target.value)
                      setCommitRulesDirty(true)
                    }}
                  />
                  <p className="nexus-project-detail-harness-help">
                    Supported kinds: <code>forbid-path</code>, <code>require-path</code>,{' '}
                    <code>forbid-content</code>, <code>require-content</code>. Path patterns are
                    globs; content patterns are regular expressions. Example:{' '}
                    <code>{`[{"id":"no-env","kind":"forbid-path","pathPattern":"*.env","errorMessage":"Do not commit environment files."}]`}</code>
                  </p>
                  <button
                    type="button"
                    disabled={harnessBusy || !commitRulesDirty}
                    onClick={async () => {
                      if (!project) return
                      try {
                        const rules = normalizeHarnessCommitRules(JSON.parse(commitRulesDraft))
                        setHarnessBusy(true)
                        setHarnessError(null)
                        const result = await window.nexusAPI.updateProject(project.id, {
                          harnessCommitRules: rules
                        })
                        if (!result.ok) {
                          setHarnessError(result.error)
                          return
                        }
                        setProject(result.value)
                        setCommitRulesDraft(
                          JSON.stringify(result.value.harnessCommitRules ?? [], null, 2)
                        )
                        setCommitRulesDirty(false)
                        refreshProjects()
                      } catch (error) {
                        setHarnessError(
                          error instanceof Error
                            ? error.message
                            : 'Commit rules must be valid JSON.'
                        )
                      } finally {
                        setHarnessBusy(false)
                      }
                    }}
                  >
                    Save commit rules
                  </button>
                </details>

                <details className="nexus-project-detail-agent-section">
                  <summary style={{ cursor: 'pointer' }}>
                    <h3 style={{ display: 'inline' }}>Connect manually (advanced)</h3>
                  </summary>
                  <p className="nexus-project-detail-harness-help" style={{ margin: '10px 0' }}>
                    For an agent that isn't started from Nexus — it self-registers by calling{' '}
                    <code>POST /session/start</code> with this shared project token, instead of
                    Nexus creating its session for it. This token is separate from every "New agent
                    session" session's own token above, so regenerating it only affects agents
                    connected this way — it never disconnects a sandboxed session.
                  </p>
                  <div className="nexus-harness-connect">
                    <code>
                      http://127.0.0.1:{harnessPort ?? '…'}/harness/{project.id}
                    </code>
                    <code className="nexus-harness-token">{project.harnessToken}</code>
                    <button
                      type="button"
                      disabled={!isHarnessPort(harnessPort)}
                      onClick={async () => {
                        if (!isHarnessPort(harnessPort)) return
                        const copied = await window.nexusAPI.copyText(
                          `Base URL: ${buildHarnessBaseUrl(harnessPort, project.id)}\nAuthorization: Bearer ${project.harnessToken}\n\nFirst call GET /help (with the Authorization header) to see the available routes and how to use them.`
                        )
                        if (!copied.ok) {
                          setHarnessError(copied.error)
                          return
                        }
                        setTokenCopied(true)
                        setTimeout(() => setTokenCopied(false), 2000)
                      }}
                    >
                      {tokenCopied ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      disabled={harnessBusy}
                      onClick={async () => {
                        if (
                          !confirm(
                            'Regenerate this shared token? Any agent connected via "Connect manually" will need the new one. Sessions started with "New agent session" are unaffected — they use their own tokens.'
                          )
                        )
                          return
                        setHarnessBusy(true)
                        setHarnessError(null)
                        const result = await window.nexusAPI.regenerateHarnessToken(id!)
                        if (result.ok) {
                          setProject(result.value)
                          refreshProjects()
                        } else {
                          setHarnessError(result.error)
                        }
                        setHarnessBusy(false)
                      }}
                    >
                      Regenerate token
                    </button>
                  </div>
                </details>

                {harnessState.questions.some((q) => q.status === 'pending') && (
                  <div className="nexus-harness-questions">
                    <h3>Agent questions awaiting an answer</h3>
                    {harnessState.questions
                      .filter((q) => q.status === 'pending')
                      .map((q) => (
                        <div key={q.id} className="nexus-harness-question">
                          <div className="nexus-harness-question-text">
                            <strong>{q.sessionTitle}</strong> asked: {q.question}
                          </div>
                          <div className="nexus-harness-form">
                            <input
                              value={answerDrafts[q.id] || ''}
                              onChange={(event) =>
                                setAnswerDrafts((prev) => ({ ...prev, [q.id]: event.target.value }))
                              }
                              placeholder="Your answer"
                              aria-label={`Answer for ${q.sessionTitle}`}
                            />
                            <button
                              type="button"
                              disabled={harnessBusy || !(answerDrafts[q.id] || '').trim()}
                              onClick={async () => {
                                const ok = await runHarnessAction(() =>
                                  window.nexusAPI.answerHarnessQuestion(
                                    id!,
                                    q.id,
                                    answerDrafts[q.id]
                                  )
                                )
                                if (ok) setAnswerDrafts((prev) => ({ ...prev, [q.id]: '' }))
                              }}
                            >
                              Answer
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                <details className="nexus-harness-automation nexus-harness-disclosure">
                  <summary>
                    <span>Reporting &amp; health</span>
                    <span
                      className={`nexus-harness-report-status ${harnessReport?.healthStatus || 'unknown'}`}
                    >
                      {harnessReport?.healthStatus || 'unknown'}
                    </span>
                  </summary>
                  <div className="nexus-harness-disclosure-content">
                    <div className="nexus-harness-automation-header">
                      <div>
                        <h3>Automated reporting</h3>
                        <p>
                          {harnessState.automation?.running
                            ? `Reports refresh every ${Math.round((harnessState.automation.reportIntervalMs || 60000) / 1000)}s.`
                            : 'Reporting will start when harness monitoring is enabled.'}
                        </p>
                      </div>
                      <span
                        className={`nexus-harness-report-status ${harnessReport?.healthStatus || 'unknown'}`}
                      >
                        {harnessReport?.healthStatus || 'unknown'}
                      </span>
                    </div>
                    {harnessReport ? (
                      <>
                        <p className="nexus-harness-report-summary">{harnessReport.summary}</p>
                        <div className="nexus-harness-report-metrics">
                          <span>
                            <strong>{harnessReport.metrics.activeSessions}</strong> active
                          </span>
                          <span>
                            <strong>{harnessReport.metrics.reviewSessions}</strong> review
                          </span>
                          <span>
                            <strong>
                              {harnessReport.metrics.usedWorkspaceSlots}/
                              {harnessReport.metrics.maximumWorkspaceSlots}
                            </strong>{' '}
                            workspaces
                          </span>
                          <span>
                            <strong>{harnessReport.metrics.pendingTasks}</strong> pending
                          </span>
                          <span>
                            <strong>{harnessReport.metrics.lockedFiles}</strong> locked
                          </span>
                          <span>
                            <strong>{harnessReport.metrics.recentEvents}</strong> events / 24h
                          </span>
                        </div>
                        {harnessReport.alerts.length > 0 && (
                          <ul className="nexus-harness-report-alerts">
                            {harnessReport.alerts.map((alert) => (
                              <li key={alert.code} className={alert.severity}>
                                <strong>{alert.title}</strong>
                                <span>{alert.detail}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="nexus-harness-report-actions">
                          <span>
                            Updated {formatDistanceToNow(new Date(harnessReport.generatedAt))} ago
                          </span>
                          <button
                            type="button"
                            disabled={harnessBusy}
                            onClick={() =>
                              runHarnessAction(() => window.nexusAPI.getHarnessReport(id!))
                            }
                          >
                            Refresh report
                          </button>
                          <button
                            type="button"
                            disabled={harnessBusy}
                            onClick={async () => {
                              setHarnessBusy(true)
                              setHarnessError(null)
                              const result = await window.nexusAPI.exportHarnessReport(
                                id!,
                                'markdown'
                              )
                              if (!result.ok) setHarnessError(result.error)
                              setHarnessBusy(false)
                            }}
                          >
                            Export Markdown
                          </button>
                          <button
                            type="button"
                            disabled={harnessBusy}
                            onClick={async () => {
                              setHarnessBusy(true)
                              setHarnessError(null)
                              const result = await window.nexusAPI.exportHarnessReport(id!, 'json')
                              if (!result.ok) setHarnessError(result.error)
                              setHarnessBusy(false)
                            }}
                          >
                            Export JSON
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="nexus-project-detail-empty">Waiting for the first report...</p>
                    )}
                  </div>
                </details>

                <div className="nexus-project-detail-agent-section">
                  <h3>Sessions</h3>
                  {reviewSessions.length > 0 && (
                    <p className="nexus-project-detail-harness-help">
                      <strong>
                        {reviewSessions.length} completed workspace
                        {reviewSessions.length === 1 ? '' : 's'} awaiting review
                      </strong>{' '}
                      — inspect the diff, then merge or discard each one to release its slot.
                      Discarding removes only that old workspace; it never deletes a queued task.
                    </p>
                  )}
                  {harnessState.activeSessions.length + reviewSessions.length > 0 ? (
                    <ul className="nexus-project-detail-session-list">
                      {[...harnessState.activeSessions, ...reviewSessions].map((s) => (
                        <li key={s.id} id={`harness-session-${s.id}`}>
                          <div className="nexus-project-detail-session-info">
                            <div className="nexus-project-detail-session-title-row">
                              <strong>{s.title}</strong>
                              <span
                                className={
                                  s.blocked
                                    ? 'nexus-project-detail-session-blocked'
                                    : 'nexus-project-detail-session-status'
                                }
                              >
                                {s.blocked
                                  ? 'Blocked — waiting on an answer'
                                  : s.status === 'done'
                                    ? 'Finished — awaiting merge or discard'
                                    : s.statusNote || 'Running'}
                              </span>
                            </div>
                            {s.workspace && (
                              <span
                                className="nexus-project-detail-session-workspace"
                                title={s.workspace.worktreePath}
                              >
                                Workspace {s.workspace.slotId} · {s.workspace.branchName}
                              </span>
                            )}
                            <span className="nexus-project-detail-session-time">
                              {s.status === 'done'
                                ? 'Agent finished'
                                : s.lastSeenAt
                                  ? `Agent last connected ${formatDistanceToNow(new Date(s.lastSeenAt))} ago`
                                  : 'Agent has not connected yet'}
                            </span>
                          </div>
                          {s.workspace && s.status !== 'done' && (
                            <button
                              type="button"
                              disabled={harnessBusy}
                              className="nexus-harness-small-button"
                              title="Opens this session's isolated workspace in the Code tab (labeled Low integrity so it can't write outside it — Windows only)"
                              onClick={() =>
                                openCodeWorkspace({
                                  label: `${s.title} (${s.workspace!.slotId})`,
                                  path: s.workspace!.worktreePath
                                })
                              }
                            >
                              Open in Code tab
                            </button>
                          )}
                          {s.workspace && (
                            <button
                              type="button"
                              disabled={harnessBusy || diffLoadingFor === s.id}
                              className="nexus-harness-small-button"
                              onClick={() => toggleSessionDiff(s.id)}
                            >
                              {diffLoadingFor === s.id
                                ? 'Loading diff…'
                                : sessionDiffs[s.id]
                                  ? 'Hide diff'
                                  : 'View diff'}
                            </button>
                          )}
                          {s.workspace && (
                            <button
                              type="button"
                              disabled={harnessBusy}
                              className="nexus-harness-small-button"
                              title={`git merge --no-ff ${s.workspace.branchName} into ${s.workspace.baseBranch}`}
                              onClick={() => {
                                if (
                                  !confirm(
                                    `Merge "${s.workspace!.branchName}" into Nexus's private "${s.workspace!.baseBranch}" integration branch? Your checked-out project is not changed.`
                                  )
                                )
                                  return
                                runHarnessAction(() =>
                                  window.nexusAPI.mergeHarnessSessionWorkspace(id!, s.id)
                                )
                              }}
                            >
                              Accept into Nexus
                            </button>
                          )}
                          {s.workspace && s.status === 'done' && (
                            <button
                              type="button"
                              disabled={harnessBusy}
                              className="nexus-harness-small-button"
                              title="Creates an isolated conflict-resolution worktree and opens it in the Code tab. It never touches the checked-out project branch."
                              onClick={() =>
                                runHarnessAction(async () => {
                                  const result = await window.nexusAPI.prepareHarnessMergeReview(
                                    id!,
                                    s.id
                                  )
                                  if (result.ok) {
                                    openCodeWorkspace({
                                      label: `${s.title} (merge review)`,
                                      path: result.value.worktreePath
                                    })
                                    setHarnessError(
                                      result.value.conflictFiles.length
                                        ? `Conflict review opened for: ${result.value.conflictFiles.join(', ')}`
                                        : 'Conflict review workspace opened. Resolve and commit there before applying it manually.'
                                    )
                                  }
                                  return result
                                })
                              }
                            >
                              Resolve conflict safely
                            </button>
                          )}
                          {s.workspace && (
                            <button
                              type="button"
                              disabled={harnessBusy}
                              className="nexus-harness-small-button nexus-harness-danger"
                              onClick={() => {
                                if (!confirmDiscardWorkspace(s)) return
                                runHarnessAction(() =>
                                  window.nexusAPI.discardHarnessSessionWorkspace(id!, s.id)
                                )
                              }}
                            >
                              Discard &amp; free slot
                            </button>
                          )}
                          {s.status !== 'done' && (
                            <button
                              type="button"
                              disabled={harnessBusy}
                              className="nexus-harness-small-button nexus-harness-danger"
                              onClick={() => {
                                if (
                                  !confirm(
                                    `Force-end session "${s.title}"? Use this only if it's stuck.`
                                  )
                                )
                                  return
                                runHarnessAction(() =>
                                  window.nexusAPI.forceEndHarnessSession(id!, s.id)
                                )
                              }}
                            >
                              Force end
                            </button>
                          )}
                          {sessionDiffs[s.id] && (
                            <div className="nexus-project-detail-session-diff">
                              <p>
                                <strong>{sessionDiffs[s.id].filesChanged}</strong> file
                                {sessionDiffs[s.id].filesChanged === 1 ? '' : 's'} changed,{' '}
                                <span className="nexus-diff-insertions">
                                  +{sessionDiffs[s.id].insertions}
                                </span>{' '}
                                <span className="nexus-diff-deletions">
                                  -{sessionDiffs[s.id].deletions}
                                </span>{' '}
                                ({sessionDiffs[s.id].branchName} vs {sessionDiffs[s.id].baseBranch})
                              </p>
                              {sessionDiffs[s.id].files.length > 0 ? (
                                <ul className="nexus-project-detail-diff-file-list">
                                  {sessionDiffs[s.id].files.map((f) => (
                                    <li key={f.path}>
                                      <code>{f.path}</code>
                                      {f.binary ? (
                                        <span> (binary)</span>
                                      ) : (
                                        <span>
                                          {' '}
                                          <span className="nexus-diff-insertions">
                                            +{f.insertions}
                                          </span>{' '}
                                          <span className="nexus-diff-deletions">
                                            -{f.deletions}
                                          </span>
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="nexus-project-detail-empty">
                                  No changes yet relative to {sessionDiffs[s.id].baseBranch}.
                                </p>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="nexus-project-detail-empty">No active sessions.</p>
                  )}
                </div>

                <div className="nexus-project-detail-agent-section">
                  <h3>File Presence</h3>
                  {harnessState.filePresence.length > 0 ? (
                    <ul className="nexus-project-detail-file-list">
                      {harnessState.filePresence.map((f) => (
                        <li key={f.path}>
                          <span className="nexus-project-detail-file-path">{f.path}</span>
                          <span className={`nexus-project-detail-file-type ${f.type}`}>
                            {f.type}
                          </span>
                          <button
                            type="button"
                            disabled={harnessBusy}
                            className="nexus-harness-small-button nexus-harness-danger"
                            onClick={() => {
                              if (!confirm(`Force-clear ${f.path}? Use this only if it's stuck.`))
                                return
                              runHarnessAction(() =>
                                window.nexusAPI.forceClearHarnessFile(id!, f.path)
                              )
                            }}
                          >
                            Force clear
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="nexus-project-detail-empty">No locked or checked out files.</p>
                  )}
                </div>

                <div className="nexus-project-detail-agent-section">
                  <h3>Snapshots & Recovery</h3>
                  <div className="nexus-harness-form">
                    <input
                      value={snapshotPath}
                      onChange={(event) => setSnapshotPath(event.target.value)}
                      placeholder="Relative file path to snapshot"
                      aria-label="Snapshot file path"
                    />
                    <button
                      type="button"
                      disabled={harnessBusy}
                      onClick={() =>
                        runHarnessAction(() =>
                          window.nexusAPI.createHarnessSnapshot(id!, snapshotPath)
                        )
                      }
                    >
                      Create snapshot
                    </button>
                  </div>
                  {harnessState.snapshots.length > 0 ? (
                    <ul className="nexus-harness-snapshot-list">
                      {harnessState.snapshots.map((snapshot) => (
                        <li key={snapshot.id}>
                          <span>{snapshot.relativePath}</span>
                          <span>{snapshot.sizeBytes} bytes</span>
                          <button
                            type="button"
                            disabled={harnessBusy}
                            onClick={() => {
                              if (
                                confirm(
                                  `Create a recovery copy of ${snapshot.relativePath} in Nexus data? The watched project will not be changed.`
                                )
                              ) {
                                runHarnessAction(() =>
                                  window.nexusAPI.restoreHarnessSnapshot(id!, snapshot.id, true)
                                )
                              }
                            }}
                          >
                            Export recovery copy
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="nexus-project-detail-empty">No snapshots created.</p>
                  )}
                  {harnessState.recoveryRecords.length > 0 && (
                    <p className="nexus-harness-recovery-note">
                      Last recovery export: {harnessState.recoveryRecords.at(-1)?.relativePath}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="nexus-project-detail-card">
                <h2>Agent Harness</h2>
                <p className="nexus-project-detail-empty">
                  No agent harness configured for this project.
                </p>
              </div>
            ))}
        </div>

        <div className="nexus-project-detail-col-right">
          {activeTab === 'insights' && (
            <div className="nexus-project-detail-card nexus-improvement-review">
              <div className="nexus-harness-automation-header">
                <div>
                  <h2>AI Improvement Review</h2>
                  <p className="nexus-project-detail-harness-help">
                    Every 15 minutes Nexus reviews only its stored monitoring history. It never
                    scans this project folder or any external files.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={async () => {
                    setReviewBusy(true)
                    setReviewError(null)
                    try {
                      const result = await window.nexusAPI.refreshImprovementReview(project.id)
                      if (!result.ok) setReviewError(result.error)
                      else {
                        setImprovementReview(result.value)
                        setAnnotationDrafts(
                          Object.fromEntries(
                            result.value.suggestions.map((suggestion) => [
                              suggestion.id,
                              suggestion.annotation
                            ])
                          )
                        )
                      }
                    } finally {
                      setReviewBusy(false)
                    }
                  }}
                >
                  {reviewBusy ? 'Reviewing…' : 'Review now'}
                </button>
              </div>
              {reviewError && <p className="nexus-project-detail-harness-error">{reviewError}</p>}
              {!improvementReview ? (
                <p className="nexus-project-detail-empty">
                  The first scheduled review has not been generated yet.
                </p>
              ) : (
                <>
                  <p className="nexus-harness-report-summary">{improvementReview.summary}</p>
                  <p className="nexus-improvement-review-meta">
                    Generated {formatDistanceToNow(new Date(improvementReview.generatedAt))} ago ·
                    evidence since {format(new Date(improvementReview.evidenceWindowStart), 'PP')}
                  </p>
                  {improvementReview.changeSummary && (
                    <p className="nexus-improvement-review-meta">
                      {improvementReview.changeSummary}
                      {improvementReview.sourceLatestAt
                        ? ` Latest source evidence ${formatDistanceToNow(new Date(improvementReview.sourceLatestAt))} ago.`
                        : ' No dated source changes were found.'}
                      {improvementReview.outputComparison
                        ? ` Output comparison: ${improvementReview.outputComparison.replace('-', ' ')}.`
                        : ''}
                    </p>
                  )}
                  {improvementReview.error ? (
                    <p className="nexus-project-detail-harness-error">{improvementReview.error}</p>
                  ) : improvementReview.suggestions.length === 0 ? (
                    <p className="nexus-project-detail-empty">No actionable improvements found.</p>
                  ) : (
                    <ul className="nexus-improvement-review-list">
                      {improvementReview.suggestions.map((suggestion) => (
                        <li key={suggestion.id}>
                          <div className="nexus-improvement-review-title">
                            <strong>{suggestion.taskName}</strong>
                            <span className={`nexus-improvement-priority ${suggestion.priority}`}>
                              {suggestion.priority}
                            </span>
                          </div>
                          <p>{suggestion.taskDescription}</p>
                          <p className="nexus-improvement-rationale">{suggestion.rationale}</p>
                          {suggestion.evidence.length > 0 && (
                            <ul className="nexus-improvement-evidence">
                              {suggestion.evidence.map((item, index) => (
                                <li key={`${suggestion.id}-${index}`}>{item}</li>
                              ))}
                            </ul>
                          )}
                          <textarea
                            value={annotationDrafts[suggestion.id] ?? ''}
                            onChange={(event) =>
                              setAnnotationDrafts((current) => ({
                                ...current,
                                [suggestion.id]: event.target.value
                              }))
                            }
                            placeholder="Human annotation"
                            aria-label={`Annotation for ${suggestion.taskName}`}
                          />
                          <div className="nexus-improvement-review-actions">
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={async () => {
                                setReviewBusy(true)
                                setReviewError(null)
                                try {
                                  const result =
                                    await window.nexusAPI.annotateImprovementSuggestion(
                                      project.id,
                                      suggestion.id,
                                      annotationDrafts[suggestion.id] ?? ''
                                    )
                                  if (!result.ok) setReviewError(result.error)
                                  else setImprovementReview(result.value)
                                } finally {
                                  setReviewBusy(false)
                                }
                              }}
                            >
                              Save annotation
                            </button>
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={() => {
                                setReviewError(null)
                                setQueueSuggestionDraft({
                                  suggestionId: suggestion.id,
                                  taskName: suggestion.taskName,
                                  taskDescription: suggestion.taskDescription
                                })
                              }}
                            >
                              {suggestion.draftPreparedAt
                                ? 'Refresh task draft'
                                : 'Prepare task draft'}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {queueSuggestionDraft && (
            <div className="nexus-project-detail-modal-backdrop">
              <div
                className="nexus-project-detail-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="queue-suggestion-title"
              >
                <h2 id="queue-suggestion-title">Prepare improvement task draft</h2>
                <p>
                  Review and edit the task before saving it as an AI-owned handoff draft. Nothing is
                  queued or sent to the harness.
                </p>
                <label>
                  Task name
                  <input
                    autoFocus
                    value={queueSuggestionDraft.taskName}
                    onChange={(event) =>
                      setQueueSuggestionDraft((draft) =>
                        draft ? { ...draft, taskName: event.target.value } : null
                      )
                    }
                  />
                </label>
                <label>
                  Task description
                  <textarea
                    value={queueSuggestionDraft.taskDescription}
                    onChange={(event) =>
                      setQueueSuggestionDraft((draft) =>
                        draft ? { ...draft, taskDescription: event.target.value } : null
                      )
                    }
                  />
                </label>
                <div className="nexus-project-detail-modal-actions">
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => setQueueSuggestionDraft(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy || !queueSuggestionDraft.taskName.trim()}
                    onClick={async () => {
                      setReviewBusy(true)
                      setReviewError(null)
                      try {
                        const result = await window.nexusAPI.prepareImprovementTaskDraft(
                          project.id,
                          queueSuggestionDraft.suggestionId,
                          queueSuggestionDraft.taskName,
                          queueSuggestionDraft.taskDescription
                        )
                        if (!result.ok) setReviewError(result.error)
                        else {
                          const copied = await window.nexusAPI.copyText(
                            `${result.value.taskName}\n\n${result.value.taskDescription}`
                          )
                          if (!copied.ok) {
                            setReviewError(copied.error)
                            return
                          }
                          setQueueSuggestionDraft(null)
                          await loadProjectData()
                        }
                      } finally {
                        setReviewBusy(false)
                      }
                    }}
                  >
                    Save draft and copy
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="nexus-project-detail-card">
              <ProjectNotesChat
                projectId={project.id}
                projectName={project.name}
                onStatusSaved={refreshProjects}
              />
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="nexus-project-detail-card">
              <h2>Project Statistics</h2>
              <div className="nexus-project-detail-stats">
                <div className="nexus-project-detail-stat-box">
                  <span className="label">Events (Recent)</span>
                  <span className="value">{activities.length}</span>
                </div>
                <div className="nexus-project-detail-stat-box">
                  <span className="label">Watcher Status</span>
                  <span className="value status-active">
                    {project.enabled ? 'Active' : 'Paused'}
                  </span>
                </div>
              </div>

              <div className="nexus-project-detail-category-stats">
                <h3>Events by Category</h3>
                <table className="nexus-project-detail-table">
                  <tbody>
                    <tr>
                      <td>Source</td>
                      <td>{activities.filter((a) => a.category === 'source').length}</td>
                    </tr>
                    <tr>
                      <td>Config</td>
                      <td>{activities.filter((a) => a.category === 'config').length}</td>
                    </tr>
                    <tr>
                      <td>Documentation</td>
                      <td>{activities.filter((a) => a.category === 'documentation').length}</td>
                    </tr>
                    <tr>
                      <td>Build</td>
                      <td>{activities.filter((a) => a.category === 'build').length}</td>
                    </tr>
                    <tr>
                      <td>Other</td>
                      <td>
                        {
                          activities.filter(
                            (a) =>
                              !['source', 'config', 'documentation', 'build'].includes(a.category)
                          ).length
                        }
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="nexus-project-detail-card">
              <h2>Recent File Activity</h2>
              {activities.length > 0 ? (
                <div className="nexus-project-detail-activity-feed">
                  {activities.map((a, i) => (
                    <div key={a.id || i} className="nexus-project-detail-activity-item">
                      <div className={`nexus-project-detail-activity-icon type-${a.type}`}></div>
                      <div className="nexus-project-detail-activity-content">
                        <div className="nexus-project-detail-activity-path" title={a.relativePath}>
                          {a.relativePath}
                        </div>
                        <div className="nexus-project-detail-activity-meta">
                          <span className="nexus-project-detail-activity-type">{a.type}</span>
                          <span className="nexus-project-detail-activity-time">
                            {format(new Date(a.timestamp), 'HH:mm:ss')}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="nexus-project-detail-empty">No recent activity.</p>
              )}
            </div>
          )}
        </div>
      </div>
      {conversationReportContextMenu && (
        <div
          className="nexus-agent-task-menu nexus-conversation-report-menu"
          role="menu"
          style={{
            left: Math.min(conversationReportContextMenu.x, window.innerWidth - 255),
            top: Math.min(conversationReportContextMenu.y, window.innerHeight - 165)
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            disabled={agentConversationBusy}
            onClick={() =>
              focusConversationReportAnnotation(conversationReportContextMenu.reportId)
            }
          >
            Annotate report
          </button>
          <button
            disabled={agentConversationBusy || conversationReportPromptDirty}
            onClick={() => {
              setConversationReportContextMenu(null)
              void generateAgentConversationReport()
            }}
          >
            Regenerate with current prompt
          </button>
          <button
            disabled={agentConversationBusy}
            onClick={() =>
              void exportAgentConversationReport(conversationReportContextMenu.reportId)
            }
          >
            Export report…
          </button>
          <div className="separator" />
          <button
            className="danger"
            disabled={agentConversationBusy}
            onClick={() =>
              void deleteAgentConversationReport(conversationReportContextMenu.reportId)
            }
          >
            Delete report
          </button>
        </div>
      )}
      {agentTaskMenu &&
        (() => {
          const planningTask =
            agentTaskMenu.kind === 'planning'
              ? planningWorkItems.find((item) => item.id === agentTaskMenu.id)
              : null
          const executionTask =
            agentTaskMenu.kind === 'execution'
              ? harnessState?.taskQueue.find((item) => item.id === agentTaskMenu.id)
              : null
          if (!planningTask && !executionTask) return null
          const stage = executionTask ? getHarnessTaskStage(executionTask) : null
          const linkedWork = executionTask
            ? planningWorkItems.find(
                (item) =>
                  item.linkedHarnessTaskId === executionTask.id ||
                  item.id === executionTask.planningWorkItemId
              )
            : null
          const queuePosition = executionTask
            ? runnableHarnessTasks.findIndex((item) => item.id === executionTask.id)
            : -1
          const executionSession = executionTask
            ? [...(harnessState?.activeSessions ?? []), ...reviewSessions].find(
                (candidate) =>
                  candidate.id === executionTask.claimedBy ||
                  candidate.id === executionTask.reservedBy
              )
            : null
          return (
            <div
              className="nexus-agent-task-menu"
              role="menu"
              style={{
                left: Math.min(agentTaskMenu.x, window.innerWidth - 255),
                top: Math.min(agentTaskMenu.y, window.innerHeight - 430)
              }}
              onClick={(event) => event.stopPropagation()}
            >
              {planningTask && (
                <>
                  <button
                    onClick={() => {
                      setAgentTaskMenu(null)
                      openPlanningTask(planningTask)
                    }}
                  >
                    ✎ Edit details
                  </button>
                  <div className="label">Move to</div>
                  <div className="grid">
                    {PROJECT_TASK_STATUSES.map((status) => (
                      <button
                        key={status.value}
                        disabled={
                          planningTaskBusy ||
                          !!planningTask.linkedHarnessTaskId ||
                          projectedPlanningTaskStatus(planningTask) === status.value
                        }
                        onClick={() => {
                          setAgentTaskMenu(null)
                          void updatePlanningTask(planningTask, { status: status.value })
                        }}
                      >
                        {status.label}
                      </button>
                    ))}
                  </div>
                  {!planningTask.linkedHarnessTaskId && planningTask.status === 'ready' && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void queuePlanningTask(planningTask)
                      }}
                    >
                      ▶ Queue for agent
                    </button>
                  )}
                  {planningTask.linkedHarnessTaskId && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void copyPlanningTaskHandoff(planningTask)
                      }}
                    >
                      ⧉ Copy prompt + token
                    </button>
                  )}
                  <div className="separator" />
                  <button
                    className="danger"
                    disabled={!canDeletePlanningTask(planningTask)}
                    onClick={() => {
                      setAgentTaskMenu(null)
                      void deletePlanningTask(planningTask)
                    }}
                  >
                    × Delete task
                  </button>
                </>
              )}
              {executionTask && (
                <>
                  {linkedWork && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        openPlanningTask(linkedWork)
                      }}
                    >
                      Open linked project task
                    </button>
                  )}
                  {linkedWork && stage === 'queued' && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void copyPlanningTaskHandoff(linkedWork)
                      }}
                    >
                      ⧉ Copy prompt + token
                    </button>
                  )}
                  {stage === 'starting' && executionSession && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void resumeSessionPrompt(executionSession, executionTask)
                      }}
                    >
                      ⧉ Show prompt again
                    </button>
                  )}
                  {stage === 'queued' && queuePosition === 0 && (
                    <button
                      disabled={workspaceSlotsFull}
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void startSandboxedSession()
                      }}
                    >
                      ▶ Start task
                    </button>
                  )}
                  {stage === 'queued' && (
                    <>
                      <div className="label">Queue position</div>
                      <div className="grid">
                        <button
                          disabled={queuePosition <= 0}
                          onClick={() => {
                            setAgentTaskMenu(null)
                            void nudgeHarnessTask(executionTask.id, -1)
                          }}
                        >
                          Move earlier
                        </button>
                        <button
                          disabled={
                            queuePosition < 0 || queuePosition >= runnableHarnessTasks.length - 1
                          }
                          onClick={() => {
                            setAgentTaskMenu(null)
                            void nudgeHarnessTask(executionTask.id, 1)
                          }}
                        >
                          Move later
                        </button>
                      </div>
                    </>
                  )}
                  {stage === 'queued' && (
                    <button
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void toggleHarnessTaskAutoContinue(executionTask)
                      }}
                    >
                      ↻ {executionTask.autoContinue ? 'Disable' : 'Enable'} auto-continue
                    </button>
                  )}
                  <div className="label">Priority</div>
                  <div className="grid">
                    {(['critical', 'high', 'medium', 'low'] as PlanningPriority[]).map(
                      (priority) => (
                        <button
                          key={priority}
                          disabled={
                            stage === 'cancelled' ||
                            (linkedWork?.priority ?? executionTask.priority) === priority
                          }
                          onClick={() => {
                            setAgentTaskMenu(null)
                            void changeHarnessTaskPriority(executionTask, priority)
                          }}
                        >
                          {priority}
                        </button>
                      )
                    )}
                  </div>
                  <div className="separator" />
                  {stage === 'queued' && (
                    <button
                      className="danger"
                      onClick={() => {
                        setAgentTaskMenu(null)
                        void cancelHarnessTask(executionTask)
                      }}
                    >
                      × Cancel task
                    </button>
                  )}
                  {(stage === 'starting' || stage === 'claimed') && (
                    <button
                      className="danger"
                      onClick={() => {
                        setAgentTaskMenu(null)
                        if (confirm(`Force-release task "${executionTask.title}"?`))
                          void runHarnessAction(() =>
                            window.nexusAPI.forceReleaseHarnessTask(id!, executionTask.id)
                          )
                      }}
                    >
                      Force release
                    </button>
                  )}
                </>
              )}
            </div>
          )
        })()}
    </div>
  )
}
