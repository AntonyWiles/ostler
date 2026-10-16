import { Suspense, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { GitProjectState } from '@shared/nexus-api'
import type { ProjectViewProps } from '../../navigation/view-props'
import { projectPath, settingsPath } from '../../navigation/paths'
import { OverviewStats } from '../planning/OverviewStats'
import { OverviewShortcuts } from '../../pins/OverviewShortcuts'
import { StatusUpdateSection } from '../../components/status-updates/StatusUpdateSection'
import { OverviewWork } from '../planning/OverviewWork'
import { MilestonesGlance } from '../planning/MilestonesGlance'
import { RecentActivity } from '../planning/RecentActivity'
import { AiSummarySection } from '../planning/AiSummarySection'
import { ProjectBriefCard } from '../project-detail/ProjectBriefCard'
import { BudgetCard } from '../../costs/BudgetCard'
import { FolderOverview } from '../project-detail/FolderOverview'
import { AutomationPromptCard } from '../project-detail/AutomationPromptCard'
import { useNexus } from '../../context/NexusContext'
import { InlineAlert, Section, Skeleton, Spinner } from '../../ui'
import { lazyNamed } from '../../lib/lazy-named'
import { ProjectSettingsDialog } from '../../components/ProjectSettingsDialog'
import '../planning/Overview.css'
import { t } from '@shared/i18n'

// The reports and the AI notes chat load after the rest of the Overview
// (P9.1): the charts and the Markdown renderer are most of its weight.
const OverviewInsights = lazyNamed(
  () => import('../planning/insights/OverviewInsights'),
  'OverviewInsights'
)
const ProjectNotesChat = lazyNamed(
  () => import('../../components/ProjectNotesChat'),
  'ProjectNotesChat'
)

const AI_TIP_KEY = 'nexus.tip.setUpAi.dismissed'

function readAiTipDismissed(): boolean {
  try {
    return localStorage.getItem(AI_TIP_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * Overview, a calm dashboard. Its Shortcuts (N5.2a), four numbers, then in order: Needs you, In
 * progress, Up next, Milestones at a glance, Recent activity, the project brief, the AI
 * summary (AI on) and the notes chat; then Insights, the charts (P6.2); with a
 * folder linked, its drift and Git status after them.
 */
export function OverviewTab({ project, ws, features }: ProjectViewProps) {
  const navigate = useNavigate()
  const { refreshProjects } = useNexus()
  const [configuring, setConfiguring] = useState(false)
  const [aiTipDismissed, setAiTipDismissed] = useState(readAiTipDismissed)
  const dismissAiTip = () => {
    setAiTipDismissed(true)
    try {
      localStorage.setItem(AI_TIP_KEY, 'true')
    } catch {
      // A per-viewer convenience: without storage the tip simply comes back.
    }
  }
  const gitState = useGitState(project.id, features.hasFolder)
  // Set up, but this project is kept out of AI: no "Set up AI" tip either.

  // Until the project's tasks first arrive, its numbers would read "0 Open".
  // A load that failed says so above the view instead.
  if (!ws.loaded && !ws.error) {
    return (
      <div className="nexus-workspace-loading">
        <Spinner label={t('navigation:projectWorkspace.loading')} />
      </div>
    )
  }

  return (
    <div className="overview">
      <OverviewShortcuts project={project} />
      <StatusUpdateSection project={project} />
      <OverviewStats ws={ws} />
      {!features.hasFolder && (
        <InlineAlert
          tone="info"
          title={t('navigation:overviewTab.softwareProject')}
          action={{
            label: t('navigation:overviewTab.linkFolder'),
            onClick: () => setConfiguring(true)
          }}
        >
          {features.agents
            ? t('navigation:overviewTab.linkFolderBrowseFiles')
            : t('navigation:overviewTab.linkFolderBrowseFiles2')}
        </InlineAlert>
      )}
      {!features.ai && !aiTipDismissed && (
        <InlineAlert
          tone="info"
          title={t('navigation:overviewTab.canHelpPlan')}
          action={{
            label: t('navigation:overviewTab.setUpAi'),
            onClick: () => navigate(settingsPath('ai'))
          }}
          onDismiss={dismissAiTip}
        >
          {t('navigation:overviewTab.canSuggestTasksBreak')}
        </InlineAlert>
      )}
      {configuring && (
        <ProjectSettingsDialog
          project={project}
          onClose={() => setConfiguring(false)}
          onChanged={() => void refreshProjects()}
        />
      )}

      <div className="overview__columns">
        <div className="overview__column">
          <OverviewWork ws={ws} />
          <MilestonesGlance
            ws={ws}
            onOpenMilestones={() => navigate(projectPath(project.id, 'milestones'))}
          />
          <RecentActivity ws={ws} />
        </div>
        <div className="overview__column">
          <BudgetCard projectId={project.id} />
          <ProjectBriefCard projectId={project.id} />
          {features.ai && <AiSummarySection ws={ws} />}
          {features.ai && (
            <Section title={t('navigation:overviewTab.notesChat')}>
              <Suspense fallback={<Skeleton lines={3} />}>
                <ProjectNotesChat
                  projectId={project.id}
                  projectName={project.name}
                  onStatusSaved={() => void refreshProjects()}
                />
              </Suspense>
            </Section>
          )}
        </div>
      </div>

      <Suspense fallback={<Skeleton lines={4} />}>
        <OverviewInsights
          ws={ws}
          onOpenMilestones={() => navigate(projectPath(project.id, 'milestones'))}
        />
      </Suspense>

      {features.hasFolder && (
        <FolderOverview
          id={project.id}
          gitState={gitState}
          recentCommits={gitState?.recentCommits ?? []}
        />
      )}
      {features.agents && <AutomationPromptCard project={project} />}
    </div>
  )
}

/** The Git state while a folder is linked, kept current by pushes. */
function useGitState(projectId: string, hasFolder: boolean): GitProjectState | null {
  const [gitState, setGitState] = useState<GitProjectState | null>(null)

  useEffect(() => {
    let active = true
    setGitState(null)
    const loadGit = async () => {
      if (!hasFolder) return
      const result = await window.nexusAPI.getGitState(projectId)
      if (active && result.ok) setGitState(result.value)
    }
    void loadGit()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.projectId === projectId && update.field === 'git') void loadGit()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [projectId, hasFolder])

  return gitState
}
