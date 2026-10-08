import { useEffect, useState } from 'react'
import type {
  PlanningReadinessReport,
  PlanningWorkItemMetrics,
  RendererProject
} from '@shared/nexus-api'
import { buildReadinessReport } from '@shared/planning-readiness'
import { plural } from '@shared/plural'
import { useFeatures } from '../../navigation/features'
import { aggregatePortfolio, type PortfolioSummary } from './portfolio-aggregation'

export function PortfolioView({ projects }: { projects: RendererProject[] }) {
  const features = useFeatures()
  const [summary, setSummary] = useState<PortfolioSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    async function load() {
      const inputs = await Promise.all(
        projects.map(async (project) => {
          const [itemsRes, milestonesRes, metricsRes, harnessRes] = await Promise.all([
            window.nexusAPI.getPlanningWorkItems(project.id),
            window.nexusAPI.getPlanningMilestones(project.id),
            window.nexusAPI.getPlanningProjectMetrics(project.id),
            window.nexusAPI.getHarnessState(project.id)
          ])
          if (!itemsRes.ok || !milestonesRes.ok || !metricsRes.ok)
            throw new Error(`Couldn't load ${project.name}. Try again in a moment.`)
          const items = itemsRes.value
          const milestones = milestonesRes.value
          const metricsByItem = new Map<string, PlanningWorkItemMetrics>()
          await Promise.all(
            items.map(async (item) => {
              const result = await window.nexusAPI.getPlanningWorkItemMetrics(item.id)
              if (result.ok) metricsByItem.set(item.id, result.value)
            })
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
          reason instanceof Error
            ? reason.message
            : "Couldn't load your projects. Try again in a moment."
        )
    })
    return () => {
      cancelled = true
    }
  }, [projects])
  if (error)
    return (
      <div className="nexus-planning-error" role="alert">
        {error}
      </div>
    )
  if (!summary)
    return (
      <section className="nexus-planning-milestones-view">
        <h2>Portfolio</h2>
        <p>Loading your projects…</p>
      </section>
    )
  return (
    <section className="nexus-planning-milestones-view" aria-label="Cross-project portfolio">
      {/* No title banner: the view switcher already says Portfolio, and the
          static caption cost ~70px of every screen to repeat it. */}
      <section className="nexus-planning-summary" aria-label="Portfolio summary">
        <div>
          <span>Projects</span>
          <strong>{summary.projects.length}</strong>
        </div>
        {features.agents && (
          <>
            <div>
              <span>Agents running</span>
              <strong>{summary.activeSessions}</strong>
            </div>
            <div>
              <span>Agent workspaces in use</span>
              <strong>
                {summary.capacityUsed}/{summary.capacityMaximum}
              </strong>
            </div>
          </>
        )}
        <div>
          <span>Risk flags</span>
          <strong>{summary.risks}</strong>
        </div>
      </section>
      <div className="nexus-planning-milestone-grid">
        {summary.projects.map((project) => (
          <article className="nexus-planning-milestone-card" key={project.projectId}>
            <header>
              <div>
                <h3>{project.projectName}</h3>
                <span className="nexus-planning-milestone-risk nexus-planning-milestone-risk--risk">
                  {project.risks.length ? plural(project.risks.length, 'risk flag') : 'On track'}
                </span>
              </div>
            </header>
            <div className="nexus-planning-milestone-metrics">
              <span>
                <strong>{project.metrics.completedCount}</strong> completed
              </span>
              <span>
                <strong>{project.metrics.itemCount}</strong> tasks
              </span>
              {features.agents && (
                <span>
                  <strong>{project.activeSessions}</strong> agents running
                </span>
              )}
            </div>
            <p>
              {features.agents &&
                `Agent workspaces ${project.capacityUsed}/${project.capacityMaximum} · `}
              Readiness {project.readiness.fail} fail, {project.readiness.warning} warning
            </p>
            {project.risks.map((risk) => (
              <p key={risk.code} title={risk.evidence}>
                ⚠ {risk.label}: {risk.evidence}
              </p>
            ))}
          </article>
        ))}
      </div>
    </section>
  )
}
