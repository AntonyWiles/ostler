import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { projectPath } from '../../navigation/paths'
import type { LibraryItem, PlanningWorkItem, Result, WorkItemSource } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { LibraryAttachPicker } from '../../components/LibraryAttachPicker'
import { KIND_LABEL } from '../project-detail/library/libraryUi'
import { useWorkItemAttachments } from './useWorkItemAttachments'
import { useFeatures } from '../../navigation/features'

/**
 * The library items a work item was written from, each at the revision it was
 * linked at. A source edited since is flagged, and "Re-draft with AI" runs the
 * existing improve flow with the sources so the task text can catch up.
 */
export function WorkItemSourcesSection({
  ws,
  workItem
}: {
  ws: PlanningWorkspace
  workItem: PlanningWorkItem
}) {
  const features = useFeatures()
  const navigate = useNavigate()
  const [sources, setSources] = useState<WorkItemSource[]>([])
  const [library, setLibrary] = useState<LibraryItem[] | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { projectId, id: workItemId } = workItem
  const attachments = useWorkItemAttachments(projectId, workItemId)

  const load = useCallback(async () => {
    const result = await window.nexusAPI.listWorkItemSources(projectId, workItemId)
    if (result.ok) setSources(result.value)
  }, [projectId, workItemId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId === projectId && update.field === 'library') void load()
      }),
    [projectId, load]
  )

  const openPicker = async () => {
    if (pickerOpen) {
      setPickerOpen(false)
      return
    }
    const result = await window.nexusAPI.listLibraryItems(projectId, {})
    if (result.ok) setLibrary(result.value)
    setPickerOpen(true)
  }

  const apply = async (call: Promise<Result<WorkItemSource[]>>) => {
    setError(null)
    const result = await call
    if (result.ok) setSources(result.value)
    else setError(result.error)
  }

  const toggle = (item: LibraryItem) =>
    void apply(
      sources.some((source) => source.item.id === item.id)
        ? window.nexusAPI.removeWorkItemSource(projectId, workItemId, item.id)
        : window.nexusAPI.addWorkItemSource(projectId, workItemId, item.id)
    )

  const changed = sources.filter((source) => source.changedSince)
  // Only what Nexus AI may read is passed; main re-checks every id anyway.
  const aiSourceIds = sources
    .filter((source) => source.item.aiAccess !== 'human-only' && !source.item.archivedAt)
    .map((source) => source.item.id)

  return (
    <section className="nexus-planning-linked-decisions nexus-planning-sources">
      <header className="nexus-planning-linked-decisions-header">
        <div>
          <strong>Sources</strong>
          <p>Library items this work item was written from.</p>
        </div>
        <div className="nexus-planning-linked-decisions-actions nexus-planning-sources-add">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openPicker()}>
            + Add source
          </button>
          {pickerOpen && library && (
            <LibraryAttachPicker
              items={library}
              selectedIds={sources.map((source) => source.item.id)}
              onToggle={toggle}
              onClose={() => setPickerOpen(false)}
              includeHumanOnly
              label="Add source"
            />
          )}
        </div>
      </header>
      {changed.length > 0 && (
        <div className="nexus-planning-sources-changed" role="status">
          <span>
            Changed since this task was written
            {changed.length === 1
              ? ` (r${changed[0].revisionAtLink} → r${changed[0].currentRevision})`
              : `: ${changed.length} sources`}
          </span>
          {features.ai && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-ai"
              disabled={ws.aiImproveBusy || aiSourceIds.length === 0}
              title={
                aiSourceIds.length === 0
                  ? 'None of these sources can be read by Nexus AI'
                  : 'Re-draft this task from the current version of its sources'
              }
              onClick={() => void ws.improveWorkItem(aiSourceIds)}
            >
              {ws.aiImproveBusy ? 'Re-drafting…' : 'Re-draft with AI'}
            </button>
          )}
        </div>
      )}
      <div className="nexus-planning-linked-decisions-list">
        {sources.map((source) => (
          <div
            key={source.item.id}
            className="nexus-planning-linked-decision-item nexus-planning-source-item"
          >
            <button
              type="button"
              className="nexus-planning-source-open"
              title="Open in Library"
              onClick={() => {
                ws.closeWorkItem()
                navigate(projectPath(projectId, 'library', { item: source.item.id }))
              }}
            >
              <span className="nexus-planning-decision-date">{KIND_LABEL[source.item.kind]}</span>
              <strong>{source.item.title}</strong>
              <span className="nexus-planning-source-revision">r{source.revisionAtLink}</span>
              {source.changedSince && (
                <span className="badge badge-warning">
                  r{source.revisionAtLink} → r{source.currentRevision}
                </span>
              )}
              {source.item.aiAccess === 'human-only' && (
                <span className="badge badge-warning">not read by AI</span>
              )}
            </button>
            {source.item.aiAccess !== 'human-only' && !source.item.archivedAt && (
              <label className="nexus-planning-source-attach">
                <input
                  type="checkbox"
                  checked={attachments.isAttached(source.item.id)}
                  onChange={(event) =>
                    void (event.target.checked
                      ? attachments.attach(source.item.id, 'human')
                      : attachments.detach(source.item.id))
                  }
                />
                Attach for agent
              </label>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={`Remove ${source.item.title} from sources`}
              onClick={() =>
                void apply(
                  window.nexusAPI.removeWorkItemSource(projectId, workItemId, source.item.id)
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
        {sources.length === 0 && (
          <div className="nexus-planning-dependencies-empty">No library sources.</div>
        )}
      </div>
      {error && <div className="nexus-planning-error">{error}</div>}
      {attachments.error && <div className="nexus-planning-error">{attachments.error}</div>}
    </section>
  )
}
