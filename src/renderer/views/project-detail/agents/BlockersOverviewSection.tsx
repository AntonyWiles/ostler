import { useCallback, useEffect, useState } from 'react'
import type { PlanningBlockerWithWorkItem, PlanningWorkItem } from '@shared/nexus-api'
import { assertResult } from '../../../utils/unwrap-result'

interface BlockersOverviewSectionProps {
  projectId: string
  openPlanningTask?: (task: PlanningWorkItem) => void
  planningWorkItems: PlanningWorkItem[]
}

/** Every open `planning_blockers` row for the project, so blockers don't have to be hunted per-task. */
export function BlockersOverviewSection({
  projectId,
  openPlanningTask,
  planningWorkItems
}: BlockersOverviewSectionProps) {
  const [blockers, setBlockers] = useState<PlanningBlockerWithWorkItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      const result = await window.nexusAPI.listOpenBlockers(projectId)
      if (result.ok) setBlockers(result.value)
    } catch {
      // Best-effort; the panel simply stays at its last known state.
    }
  }, [projectId])

  useEffect(() => {
    void load()
    const interval = setInterval(() => void load(), 15000)
    return () => clearInterval(interval)
  }, [load])

  const resolve = async (blockerId: string, choice: string) => {
    setBusyId(blockerId)
    setError(null)
    try {
      const result = await window.nexusAPI.resolveBlocker(blockerId, choice, '')
      assertResult(result)
      setBlockers((current) => current.filter((blocker) => blocker.id !== blockerId))
    } catch (resolveError) {
      setError(resolveError instanceof Error ? resolveError.message : 'Failed to resolve blocker')
    } finally {
      setBusyId(null)
    }
  }

  if (blockers.length === 0 && !error) return null

  return (
    <section className="nexus-project-detail-card nexus-blockers-overview" aria-label="Blockers">
      <h2>Blockers</h2>
      {error && <p className="nexus-project-detail-harness-error">{error}</p>}
      <div className="nexus-blockers-overview-list">
        {blockers.map((blocker) => (
          <article key={blocker.id} className="nexus-blockers-overview-item">
            <header>
              <button
                type="button"
                className="nexus-blockers-overview-task-link"
                onClick={() => {
                  const item = planningWorkItems.find(
                    (candidate) => candidate.id === blocker.workItemId
                  )
                  if (item && openPlanningTask) openPlanningTask(item)
                }}
              >
                {blocker.workItemCode ? `${blocker.workItemCode} · ` : ''}
                {blocker.workItemTitle}
              </button>
              <span className="nexus-blockers-overview-age">
                {formatAge(Date.now() - blocker.reportedAt)}
              </span>
            </header>
            <p>{blocker.description}</p>
            {blocker.resolutionOptions.length > 0 ? (
              <div className="nexus-blockers-overview-options">
                {blocker.resolutionOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === blocker.id}
                    onClick={() => void resolve(blocker.id, option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyId === blocker.id}
                onClick={() => void resolve(blocker.id, 'resolved')}
              >
                Mark resolved
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}

function formatAge(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / 60000)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
