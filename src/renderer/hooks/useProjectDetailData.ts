import { useState, useEffect, useCallback, useRef } from 'react'
import {
  WatchedProject,
  GitProjectState,
  HarnessReport,
  HarnessProjectState,
  NexusWorkspaceComparison,
  GitCommit,
  PlanningMilestone,
  PlanningWorkItem,
  AIProjectBrief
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
  const [planningMilestones, setPlanningMilestones] = useState<PlanningMilestone[]>([])
  const [planningWorkItems, setPlanningWorkItems] = useState<PlanningWorkItem[]>([])
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)
  const [harnessError, setHarnessError] = useState<string | null>(null)

  const planningLoadEpoch = useRef(0)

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

      const briefRes = await window.nexusAPI.getAIProjectBrief(id)
      if (briefRes.ok) setProjectBrief(briefRes.value)
      const configRes = await window.nexusAPI.getConfig()
      if (configRes.ok) setHarnessPort(configRes.value.harness.port)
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
    planningMilestones,
    setPlanningMilestones,
    planningWorkItems,
    setPlanningWorkItems,
    projectBrief,
    setProjectBrief,
    harnessError,
    setHarnessError,
    planningLoadEpoch,
    loadProjectData,
    refreshWorkspaceComparison,
    importHumanCheckoutIntoControl
  }
}
