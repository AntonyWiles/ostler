import { useCallback, useEffect, useState } from 'react'
import { RECYCLE_BIN_RETENTION_DAYS, type PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The project archive (`mode="archive"`) and recycle bin (`mode="bin"`).
 * Both list items the Board no longer shows; restoring sends them back.
 * Permanent deletion is only offered from the bin, behind a two-step button
 * rather than a native confirm().
 */
export function ArchiveView({ ws, mode }: { ws: PlanningWorkspace; mode: 'archive' | 'bin' }) {
  const [items, setItems] = useState<PlanningWorkItem[]>([])
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!ws.projectId) return
    const result = await window.nexusAPI.getPlanningWorkItems(
      ws.projectId,
      mode === 'archive' ? 'archived' : 'deleted'
    )
    if (result.ok) setItems(result.value)
    else setError(result.error)
  }, [ws.projectId, mode])

  useEffect(() => {
    setConfirmingId(null)
    void load()
  }, [load])

  // Housekeeping can move items while this view is open.
  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId === ws.projectId && update.field === 'planning') void load()
      }),
    [ws.projectId, load]
  )

  const act = async (
    item: PlanningWorkItem,
    action: () => Promise<{ ok: boolean; error?: string }>
  ) => {
    setBusyId(item.id)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error || 'Action failed')
        return
      }
      setItems((current) => current.filter((candidate) => candidate.id !== item.id))
      setConfirmingId(null)
      await ws.loadPlanning()
    } finally {
      setBusyId(null)
    }
  }

  const needle = query.trim().toLowerCase()
  const visible = needle
    ? items.filter(
        (item) =>
          item.title.toLowerCase().includes(needle) ||
          item.description.toLowerCase().includes(needle) ||
          item.labels.some((label) => label.toLowerCase().includes(needle))
      )
    : items
  const sorted = [...visible].sort(
    (a, b) =>
      ((mode === 'archive' ? b.archivedAt : b.deletedAt) ?? 0) -
      ((mode === 'archive' ? a.archivedAt : a.deletedAt) ?? 0)
  )

  const daysLeft = (item: PlanningWorkItem) =>
    Math.max(
      0,
      Math.ceil(((item.deletedAt ?? 0) + RECYCLE_BIN_RETENTION_DAYS * DAY_MS - Date.now()) / DAY_MS)
    )

  return (
    <section
      className="nexus-planning-decisions"
      aria-label={mode === 'archive' ? 'Archive' : 'Recycle bin'}
    >
      <header className="nexus-planning-decisions-header">
        <div>
          <h2>{mode === 'archive' ? 'Archive' : 'Recycle bin'}</h2>
          <p>
            {mode === 'archive'
              ? 'Finished tasks moved off the Board. They keep their agent report and history; restore one to put it back on the Board.'
              : `Deleted tasks. Each is kept for ${RECYCLE_BIN_RETENTION_DAYS} days, then deleted for good.`}
          </p>
        </div>
        <div className="nexus-planning-decisions-actions">
          <input
            type="search"
            placeholder="Search"
            aria-label={mode === 'archive' ? 'Search the archive' : 'Search the recycle bin'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </header>

      {error && (
        <div className="nexus-planning-error" role="alert">
          {error}
        </div>
      )}

      {sorted.length === 0 ? (
        <p className="nexus-planning-empty">
          {needle
            ? 'Nothing matches that search.'
            : mode === 'archive'
              ? 'Nothing archived yet. Archive a finished task from its card menu.'
              : 'The recycle bin is empty.'}
        </p>
      ) : (
        <ul className="nexus-planning-decisions-list">
          {sorted.map((item) => {
            const busy = busyId === item.id
            const when = mode === 'archive' ? item.archivedAt : item.deletedAt
            return (
              <li key={item.id} className="nexus-planning-decision-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{item.title}</strong>
                    <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--font-sm)' }}>
                      {item.taskCode ? `${item.taskCode} · ` : ''}
                      {ws.milestoneNames.get(item.milestoneId ?? '') ?? 'No milestone'} ·{' '}
                      {mode === 'archive' ? 'Archived' : 'Deleted'}{' '}
                      {when ? new Date(when).toLocaleDateString() : ''}
                      {mode === 'bin' && ` · deleted for good in ${daysLeft(item)} days`}
                    </div>
                  </div>
                  <div className="nexus-planning-decisions-actions">
                    {mode === 'archive' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void act(item, () => window.nexusAPI.unarchivePlanningWorkItem(item.id))
                          }
                        >
                          Restore to Board
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void act(item, () => window.nexusAPI.deletePlanningWorkItem(item.id))
                          }
                        >
                          Move to bin
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void act(item, () => window.nexusAPI.restorePlanningWorkItem(item.id))
                          }
                        >
                          Restore
                        </button>
                        {confirmingId === item.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ color: 'var(--color-error)' }}
                              disabled={busy}
                              onClick={() =>
                                void act(item, () =>
                                  window.nexusAPI.deletePlanningWorkItemForever(item.id)
                                )
                              }
                            >
                              Delete forever
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirmingId(null)}
                            >
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => setConfirmingId(item.id)}
                          >
                            Delete forever…
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
