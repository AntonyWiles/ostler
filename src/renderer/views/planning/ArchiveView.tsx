import { useCallback, useEffect, useState } from 'react'
import { plural } from '@shared/plural'
import { RECYCLE_BIN_RETENTION_DAYS, type PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  Button,
  Checkbox,
  EmptyState,
  InlineAlert,
  SearchField,
  StatusBadge,
  Toolbar,
  useConfirm,
  useToast,
  VisuallyHidden
} from '../../ui'
import { Archive, RotateCcw, Trash2 } from '../../ui/icons'
import './ArchiveView.css'

const DAY_MS = 24 * 60 * 60 * 1000

type Result = { ok: boolean; error?: string }

/** Days until a binned item is deleted for good. */
export function purgeDaysLeft(deletedAt: number | null | undefined, now = Date.now()): number {
  return Math.max(
    0,
    Math.ceil(((deletedAt ?? 0) + RECYCLE_BIN_RETENTION_DAYS * DAY_MS - now) / DAY_MS)
  )
}

/**
 * The project archive (`mode="archive"`) and recycle bin (`mode="bin"`), one
 * table-like list: title, status, the date it left the Board, and in the bin
 * when it is purged. Restoring and moving to the bin happen at once with an
 * undo; deleting forever can't be undone, so it asks first, naming the count.
 */
export function ArchiveView({ ws, mode }: { ws: PlanningWorkspace; mode: 'archive' | 'bin' }) {
  const [items, setItems] = useState<PlanningWorkItem[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useConfirm()
  const { toastUndo } = useToast()
  const isBin = mode === 'bin'

  const load = useCallback(async () => {
    if (!ws.projectId) return
    const result = await window.nexusAPI.getPlanningWorkItems(
      ws.projectId,
      isBin ? 'deleted' : 'archived'
    )
    if (result.ok) {
      setItems(result.value)
      setSelected((current) => {
        const ids = new Set(result.value.map((item) => item.id))
        return new Set([...current].filter((id) => ids.has(id)))
      })
    } else setError(result.error)
  }, [ws.projectId, isBin])

  useEffect(() => {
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

  /** Runs `action` on each item; returns the ones it worked for. */
  const run = async (
    targets: PlanningWorkItem[],
    action: (item: PlanningWorkItem) => Promise<Result>
  ): Promise<PlanningWorkItem[]> => {
    setBusy(true)
    setError(null)
    const done: PlanningWorkItem[] = []
    try {
      for (const item of targets) {
        const result = await action(item)
        if (result.ok) done.push(item)
        else setError(result.error || `Couldn't change "${item.title}". Try again.`)
      }
      const doneIds = new Set(done.map((item) => item.id))
      setItems((current) => current.filter((item) => !doneIds.has(item.id)))
      setSelected((current) => new Set([...current].filter((id) => !doneIds.has(id))))
      await ws.loadPlanning()
    } finally {
      setBusy(false)
    }
    return done
  }

  const after = async () => {
    await load()
    await ws.loadPlanning()
  }

  const restore = async (targets: PlanningWorkItem[]) => {
    const done = await run(targets, (item) =>
      isBin
        ? window.nexusAPI.restorePlanningWorkItem(item.id)
        : window.nexusAPI.unarchivePlanningWorkItem(item.id)
    )
    if (done.length === 0) return
    toastUndo(
      done.length === 1 ? `Restored "${done[0].title}"` : `Restored ${plural(done.length, 'task')}`,
      async () => {
        for (const item of done)
          await (isBin
            ? window.nexusAPI.deletePlanningWorkItem(item.id)
            : window.nexusAPI.archivePlanningWorkItem(item.id))
        await after()
      }
    )
  }

  const moveToBin = async (targets: PlanningWorkItem[]) => {
    const done = await run(targets, (item) => window.nexusAPI.deletePlanningWorkItem(item.id))
    if (done.length === 0) return
    toastUndo(
      done.length === 1
        ? `Moved "${done[0].title}" to the recycle bin`
        : `Moved ${plural(done.length, 'task')} to the recycle bin`,
      async () => {
        for (const item of done) await window.nexusAPI.restorePlanningWorkItem(item.id)
        await after()
      }
    )
  }

  const deleteForever = async (targets: PlanningWorkItem[]) => {
    const ok = await confirm({
      title:
        targets.length === 1
          ? `Delete "${targets[0].title}" forever?`
          : `Delete ${plural(targets.length, 'task')} forever?`,
      body: `${targets.length === 1 ? 'It is' : 'They are'} removed from the recycle bin and can't be restored.`,
      confirmLabel:
        targets.length === 1
          ? 'Delete forever'
          : `Delete ${plural(targets.length, 'task')} forever`,
      cancelLabel: 'Keep',
      tone: 'danger'
    })
    if (ok) await run(targets, (item) => window.nexusAPI.deletePlanningWorkItemForever(item.id))
  }

  const needle = query.trim().toLowerCase()
  const visible = (
    needle
      ? items.filter(
          (item) =>
            item.title.toLowerCase().includes(needle) ||
            item.description.toLowerCase().includes(needle) ||
            item.labels.some((label) => label.toLowerCase().includes(needle))
        )
      : items
  )
    .slice()
    .sort(
      (a, b) =>
        ((isBin ? b.deletedAt : b.archivedAt) ?? 0) - ((isBin ? a.deletedAt : a.archivedAt) ?? 0)
    )
  const chosen = visible.filter((item) => selected.has(item.id))
  const allChosen = visible.length > 0 && chosen.length === visible.length

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <section className="archive-view" aria-label={isBin ? 'Recycle bin' : 'Archive'}>
      <header className="archive-view__header">
        <p className="archive-view__intro">
          {isBin
            ? `Deleted tasks. Each is kept for ${RECYCLE_BIN_RETENTION_DAYS} days, then deleted for good.`
            : 'Finished tasks moved off the Board. They keep their agent report and history; restore one to put it back on the Board.'}
        </p>
      </header>

      <Toolbar label={isBin ? 'Recycle bin actions' : 'Archive actions'}>
        {chosen.length > 0 ? (
          <>
            <span className="archive-view__count">{chosen.length} selected</span>
            <Button icon={RotateCcw} disabled={busy} onClick={() => void restore(chosen)}>
              Restore {chosen.length}
            </Button>
            {isBin ? (
              <Button
                variant="danger"
                icon={Trash2}
                disabled={busy}
                onClick={() => void deleteForever(chosen)}
              >
                Delete {chosen.length} forever…
              </Button>
            ) : (
              <Button icon={Trash2} disabled={busy} onClick={() => void moveToBin(chosen)}>
                Move {chosen.length} to recycle bin
              </Button>
            )}
            <Button variant="ghost" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </>
        ) : (
          <SearchField
            label={isBin ? 'Search the recycle bin' : 'Search the archive'}
            hideLabel
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
          />
        )}
      </Toolbar>

      {error && (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={isBin ? Trash2 : Archive}
          title={
            needle
              ? 'Nothing matches that search'
              : isBin
                ? 'The recycle bin is empty'
                : 'Nothing archived yet'
          }
          description={
            needle
              ? 'Try fewer or different words.'
              : isBin
                ? 'Tasks you delete wait here for a while, so you can restore them.'
                : 'Archive a finished task from its card menu to keep the Board short.'
          }
        />
      ) : (
        <div
          className="archive-table"
          role="table"
          aria-label={isBin ? 'Deleted tasks' : 'Archived tasks'}
        >
          <div className="archive-table__row archive-table__row--head" role="row">
            <span role="columnheader">
              <Checkbox
                label={null}
                aria-label="Select all"
                checked={allChosen}
                indeterminate={chosen.length > 0 && !allChosen}
                onChange={(event) =>
                  setSelected(
                    event.target.checked ? new Set(visible.map((item) => item.id)) : new Set()
                  )
                }
              />
            </span>
            <span role="columnheader">Title</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">{isBin ? 'Deleted' : 'Archived'}</span>
            {isBin && <span role="columnheader">Purge</span>}
            <span role="columnheader">
              <VisuallyHidden>Actions</VisuallyHidden>
            </span>
          </div>
          {visible.map((item) => {
            const when = isBin ? item.deletedAt : item.archivedAt
            return (
              <div key={item.id} className="archive-table__row" role="row">
                <span role="cell">
                  <Checkbox
                    label={null}
                    aria-label={`Select ${item.title}`}
                    checked={selected.has(item.id)}
                    onChange={(event) => toggle(item.id, event.target.checked)}
                  />
                </span>
                <span role="cell" className="archive-table__title">
                  <span title={item.title}>{item.title}</span>
                  <span className="archive-table__muted">
                    {item.taskCode ? `${item.taskCode} · ` : ''}
                    {ws.milestoneNames.get(item.milestoneId ?? '') ?? 'No milestone'}
                  </span>
                </span>
                <span role="cell">
                  <StatusBadge status={item.status} />
                </span>
                <span role="cell" className="archive-table__muted">
                  <span className="archive-table__when-label">
                    {isBin ? 'Deleted' : 'Archived'}{' '}
                  </span>
                  {when ? new Date(when).toLocaleDateString() : ''}
                </span>
                {isBin && (
                  <span role="cell" className="archive-table__muted">
                    Purges in {plural(purgeDaysLeft(item.deletedAt), 'day')}
                  </span>
                )}
                <span role="cell" className="archive-table__actions">
                  <Button size="sm" disabled={busy} onClick={() => void restore([item])}>
                    Restore
                  </Button>
                  {isBin ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void deleteForever([item])}
                    >
                      Delete forever…
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void moveToBin([item])}
                    >
                      Move to recycle bin
                    </Button>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
