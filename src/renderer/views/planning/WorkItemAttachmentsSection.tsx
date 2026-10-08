import { useState } from 'react'
import type { LibraryItem, PlanningWorkItem } from '@shared/nexus-api'
import { LIBRARY_MAX_TASK_ATTACHMENTS } from '@shared/nexus-api'
import { LibraryAttachPicker } from '../../components/LibraryAttachPicker'
import { KIND_LABEL } from '../project-detail/library/libraryUi'
import { ATTACHED_BY_LABEL, useWorkItemAttachments } from './useWorkItemAttachments'

/**
 * "For the agent": library items attached for this work item's agent. The
 * task text lists them, and every coding session can read them, read-only:
 * an embedded one as copies, an external one over the harness API. Only
 * items Nexus AI may read can be attached; nothing else in the Library
 * reaches an agent.
 */
export function WorkItemAttachmentsSection({ workItem }: { workItem: PlanningWorkItem }) {
  const { projectId, id: workItemId } = workItem
  const { attachments, error, attach, detach, isAttached } = useWorkItemAttachments(
    projectId,
    workItemId
  )
  const [library, setLibrary] = useState<LibraryItem[] | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  const openPicker = async () => {
    if (pickerOpen) {
      setPickerOpen(false)
      return
    }
    const result = await window.nexusAPI.listLibraryItems(projectId, {})
    if (result.ok) setLibrary(result.value)
    setPickerOpen(true)
  }

  return (
    <section className="nexus-planning-linked-decisions nexus-planning-sources nexus-planning-attachments">
      <header className="nexus-planning-linked-decisions-header">
        <div>
          <strong>For the agent</strong>
          <p>
            Library items the agent is given with this task, read-only. Up to{' '}
            {LIBRARY_MAX_TASK_ATTACHMENTS}.
          </p>
        </div>
        <div className="nexus-planning-linked-decisions-actions nexus-planning-sources-add">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={attachments.length >= LIBRARY_MAX_TASK_ATTACHMENTS && !pickerOpen}
            onClick={() => void openPicker()}
          >
            + Attach from Library
          </button>
          {pickerOpen && library && (
            // Without includeHumanOnly the picker offers AI-visible items only.
            <LibraryAttachPicker
              items={library}
              selectedIds={attachments.map((attachment) => attachment.item.id)}
              onToggle={(item) =>
                void (isAttached(item.id) ? detach(item.id) : attach(item.id, 'human'))
              }
              onClose={() => setPickerOpen(false)}
              label="Attach for agent"
            />
          )}
        </div>
      </header>
      <div className="nexus-planning-linked-decisions-list">
        {attachments.map((attachment) => {
          const unavailable =
            attachment.item.aiAccess === 'human-only' || Boolean(attachment.item.archivedAt)
          return (
            <div
              key={attachment.item.id}
              className="nexus-planning-linked-decision-item nexus-planning-source-item"
            >
              <span className="nexus-planning-source-open">
                <span className="nexus-planning-decision-date">
                  {KIND_LABEL[attachment.item.kind]}
                </span>
                <strong>{attachment.item.title}</strong>
                <span className="nexus-planning-source-revision">
                  r{attachment.revisionAtAttach}
                </span>
                <span className="nexus-planning-source-revision">
                  attached by {ATTACHED_BY_LABEL[attachment.attachedBy]}
                </span>
                {attachment.changedSince && (
                  <span
                    className="badge badge-warning"
                    title={`The agent gets the current revision, r${attachment.currentRevision}`}
                  >
                    changed since (r{attachment.revisionAtAttach} → r{attachment.currentRevision})
                  </span>
                )}
                {unavailable && (
                  <span
                    className="badge badge-warning"
                    title="Human-only and archived items are skipped when an agent run starts"
                  >
                    not given to agents
                  </span>
                )}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Remove ${attachment.item.title} from the agent's attachments`}
                onClick={() => void detach(attachment.item.id)}
              >
                Remove
              </button>
            </div>
          )
        })}
        {attachments.length === 0 && (
          <div className="nexus-planning-dependencies-empty">Nothing attached for the agent.</div>
        )}
      </div>
      {error && <div className="nexus-planning-error">{error}</div>}
    </section>
  )
}
