import { useEffect, useState } from 'react'
import type {
  PlanningReadinessReport,
  PlanningWorkItemMetrics,
  WatchedProject
} from '@shared/nexus-api'
import { buildReadinessReport } from '@shared/planning-readiness'
import { aggregatePortfolio, type PortfolioSummary } from './portfolio-aggregation'

export function PortfolioView({ projects }: { projects: WatchedProject[] }) {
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
            throw new Error(`Could not load ${project.name}`)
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
        setError(reason instanceof Error ? reason.message : 'Portfolio data failed to load')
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
        <p>Loading portfolio evidence…</p>
      </section>
    )
  return (
    <section className="nexus-planning-milestones-view" aria-label="Cross-project portfolio">
      <header>
        <div>
          <span className="nexus-planning-eyebrow">PORTFOLIO</span>
          <h2>Cross-project portfolio</h2>
          <p>Read-only aggregation of deterministic planning and harness evidence.</p>
        </div>
      </header>
      <section className="nexus-planning-summary" aria-label="Portfolio summary">
        <div>
          <span>Projects</span>
          <strong>{summary.projects.length}</strong>
        </div>
        <div>
          <span>Active sessions</span>
          <strong>{summary.activeSessions}</strong>
        </div>
        <div>
          <span>Workspace capacity</span>
          <strong>
            {summary.capacityUsed}/{summary.capacityMaximum}
          </strong>
        </div>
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
                  {project.risks.length
                    ? `${project.risks.length} risk flag${project.risks.length === 1 ? '' : 's'}`
                    : 'On track'}
                </span>
              </div>
            </header>
            <div className="nexus-planning-milestone-metrics">
              <span>
                <strong>{project.metrics.completedCount}</strong> completed
              </span>
              <span>
                <strong>{project.metrics.itemCount}</strong> work items
              </span>
              <span>
                <strong>{project.activeSessions}</strong> active agents
              </span>
            </div>
            <p>
              Capacity {project.capacityUsed}/{project.capacityMaximum} · Readiness{' '}
              {project.readiness.fail} fail, {project.readiness.warning} warning
            </p>
            {project.risks.map((risk) => (
              <p key={risk.code} title={risk.evidence}>
                ⚠ {risk.label}: {risk.evidence}
              </p>
            ))}
          </article>
        ))}
      </div>
      <aside className="nexus-planning-brief">
        <strong>Optional AI tools</strong>
        <p>
          Ask the existing advisory AI to summarize attention areas, suggest capacity focus, or
          identify rising risk. Any narration must cite the deterministic facts shown above and
          never queues or reassigns work.
        </p>
      </aside>
    </section>
  )
}
