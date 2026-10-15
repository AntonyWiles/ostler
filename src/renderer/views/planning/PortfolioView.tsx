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
import { groupProjectsByArea, type ProjectArea } from '@shared/project-areas'
import { ProjectMark } from '../../components/ProjectMark'

/**
 * Home's project cards: the colour dot (or the project's icon), health,
 * progress across the project's tasks, and the counts in words. A card opens
 * the project. With areas (N5.1) the cards group under area headings, in the
 * sidebar's grouping.
 */
export function PortfolioView({
  projects,
  areas = []
}: {
  projects: RendererProject[]
  areas?: ProjectArea[]
}) {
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
  const byId = new Map(projects.map((project) => [project.id, project]))
  const grouped = areas.length > 0
  const CardHeading = grouped ? 'h4' : 'h3'
  const groups = groupProjectsByArea(
    summary.projects.map((entry) => ({ ...entry, areaId: byId.get(entry.projectId)?.areaId })),
    areas
  ).filter((group) => group.projects.length > 0)
  const cards = (list: PortfolioSummary['projects'], label: string) => (
    <ul className="portfolio" aria-label={label}>
      {list.map((project) => {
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
                <ProjectMark project={byId.get(project.projectId)} className="portfolio__dot" />
                <CardHeading className="portfolio__name" title={project.projectName}>
                  {project.projectName}
                </CardHeading>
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
                    t('tasks:portfolioView.agentsRunning', { count: project.activeSessions })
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
  if (!grouped) return cards(summary.projects, t('tasks:portfolioView.projects'))
  return (
    <div className="portfolio-areas">
      {groups.map((group) => {
        const name = group.area?.name ?? t('projects:areas.noArea')
        return (
          <section key={group.area?.id ?? ''} className="portfolio-area">
            <h3 className="portfolio-area__title">{name}</h3>
            {cards(group.projects, name)}
          </section>
        )
      })}
    </div>
  )
}
