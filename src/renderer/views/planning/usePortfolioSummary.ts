import { useEffect, useState } from 'react'
import type {
  PlanningReadinessReport,
  PlanningWorkItemMetrics,
  RendererProject
} from '@shared/nexus-api'
import { buildReadinessReport } from '@shared/planning-readiness'
import { t } from '@shared/i18n'
import { aggregatePortfolio, type PortfolioSummary } from './portfolio-aggregation'

/**
 * Home's project summaries (progress, blockers, risks, next milestone), loaded
 * once for the cards and the board of projects (N5.3) alike. Reloads when main
 * says a task changed anywhere, or the projects change.
 */
export function usePortfolioSummary(projects: RendererProject[]): {
  summary: PortfolioSummary | null
  error: string | null
} {
  const [summary, setSummary] = useState<PortfolioSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Reload when main says a task changed anywhere, as the rest of Home does
  // (useHomeFeed); otherwise the counts stay at whatever they were on first load.
  const [version, setVersion] = useState(0)
  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.field === 'home' || update.field === 'planning') setVersion((v) => v + 1)
      }),
    []
  )
  useEffect(() => {
    let cancelled = false
    async function load() {
      const inputs = await Promise.all(
        projects.map(async (project) => {
          // Five calls a project; the task metrics come in one (P9.1), not
          // one call per task, which flooded main with thousands at start-up.
          const [itemsRes, milestonesRes, metricsRes, harnessRes, itemMetricsRes] =
            await Promise.all([
              window.nexusAPI.getPlanningWorkItems(project.id),
              window.nexusAPI.getPlanningMilestones(project.id),
              window.nexusAPI.getPlanningProjectMetrics(project.id),
              window.nexusAPI.getHarnessState(project.id),
              window.nexusAPI.getPlanningProjectWorkItemMetrics(project.id)
            ])
          if (!itemsRes.ok || !milestonesRes.ok || !metricsRes.ok)
            throw new Error(t('tasks:portfolioView.couldntLoadProject', { project: project.name }))
          const items = itemsRes.value
          const milestones = milestonesRes.value
          const metricsByItem = new Map<string, PlanningWorkItemMetrics>(
            itemMetricsRes.ok ? Object.entries(itemMetricsRes.value) : []
          )
          const readiness: PlanningReadinessReport[] = milestones.map((milestone) =>
            buildReadinessReport(milestone.id, {
              items: items.filter((item) => item.milestoneId === milestone.id),
              metrics: metricsByItem,
              reviewCount: harnessRes.ok ? harnessRes.value.reviewSessions.length : 0,
              pendingQuestionCount: harnessRes.ok
                ? harnessRes.value.questions.filter((question) => question.status === 'pending')
                    .length
                : 0,
              gitDirty: false,
              gitConflicted: 0
            })
          )
          return {
            projectId: project.id,
            projectName: project.name,
            workItems: items,
            milestones,
            metrics: metricsRes.value,
            readiness,
            harness: harnessRes.ok ? harnessRes.value : null
          }
        })
      )
      if (!cancelled) setSummary(aggregatePortfolio(inputs))
    }
    load().catch((reason: unknown) => {
      if (!cancelled)
        setError(
          reason instanceof Error ? reason.message : t('tasks:portfolioView.couldntLoadProjectsTry')
        )
    })
    return () => {
      cancelled = true
    }
  }, [projects, version])
  return { summary, error }
}
