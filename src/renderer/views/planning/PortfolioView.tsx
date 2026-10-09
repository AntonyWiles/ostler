import { useEffect, useState } from 'react'
import type {
  PlanningReadinessReport,
  PlanningWorkItemMetrics,
  RendererProject
} from '@shared/nexus-api'
import { buildReadinessReport } from '@shared/planning-readiness'
import { useFeatures } from '../../navigation/features'
import { useNavigate } from 'react-router-dom'
import { projectHealth } from '@shared/planning/health'
import { projectPath } from '../../navigation/paths'
import { Card, InlineAlert, ProgressBar, Skeleton } from '../../ui'
import { aggregatePortfolio, type PortfolioSummary } from './portfolio-aggregation'
import { HealthBadge } from './HealthBadge'
import './PortfolioView.css'
import { t } from '@shared/i18n'

/**
 * Home's project cards: the colour dot, health, progress across the project's
 * tasks, and the counts in words. A card opens the project.
 */
export function PortfolioView({ projects }: { projects: RendererProject[] }) {
  const navigate = useNavigate()
  const features = useFeatures()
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
  if (error) return <InlineAlert tone="danger">{error}</InlineAlert>
  if (!summary) return <Skeleton lines={3} />
  const colorOf = new Map(projects.map((project) => [project.id, project.color]))
  return (
    <ul className="portfolio" aria-label={t('tasks:portfolioView.projects')}>
      {summary.projects.map((project) => {
        const health = projectHealth({ blockedCount: project.blockedCount, risks: project.risks })
        const open = project.taskCount - project.doneCount
        return (
          <li key={project.projectId}>
            <Card
              as="article"
              interactive
              aria-label={project.projectName}
              className="portfolio__card"
              onClick={() => navigate(projectPath(project.projectId, 'overview'))}
            >
              <div className="portfolio__head">
                <span
                  className="portfolio__dot"
                  style={{ background: colorOf.get(project.projectId) }}
                  aria-hidden="true"
                />
                <h3 className="portfolio__name" title={project.projectName}>
                  {project.projectName}
                </h3>
                <HealthBadge verdict={health} />
              </div>
              <ProgressBar
                label={t('tasks:portfolioView.progress', { projectName: project.projectName })}
                value={project.doneCount}
                max={Math.max(project.taskCount, 1)}
                valueText={t('tasks:portfolioView.tasksDone', {
                  count: project.taskCount,
                  doneCount: project.doneCount
                })}
                tone={health.health === 'on-track' ? 'success' : 'accent'}
              />
              <p className="portfolio__counts">
                {[
                  t('tasks:portfolioView.openTasksDone', {
                    count: open,
                    doneCount: project.doneCount
                  }),
                  project.blockedCount > 0 &&
                    t('tasks:portfolioView.blocked', { count: project.blockedCount }),
                  features.agents &&
                    t('tasks:portfolioView.agentsRunningWorkspacesUse', {
                      count: project.activeSessions,
                      used: project.capacityUsed,
                      maximum: project.capacityMaximum
                    })
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {project.risks.length > 0 && (
                <ul className="portfolio__risks">
                  {project.risks.map((risk) => (
                    <li key={risk.code}>
                      <strong>{risk.label}.</strong> {risk.evidence}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </li>
        )
      })}
    </ul>
  )
}
