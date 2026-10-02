import { useEffect, useState } from 'react'
import type { LibraryItem } from '@shared/nexus-api'
import { KIND_LABEL } from '../views/project-detail/library/libraryUi'

// One library listing per project for every toggle on screen: a task-split
// review can show sixty of them. Cleared when the library changes.
const itemsByProject = new Map<string, Promise<LibraryItem[]>>()

function libraryItems(projectId: string): Promise<LibraryItem[]> {
  let pending = itemsByProject.get(projectId)
  if (!pending) {
    pending = window.nexusAPI
      .listLibraryItems(projectId, {})
      .then((result) => (result.ok ? result.value : []))
    itemsByProject.set(projectId, pending)
  }
  return pending
}

function useLibraryItems(projectId: string): LibraryItem[] {
  const [items, setItems] = useState<LibraryItem[]>([])
  useEffect(() => {
    let live = true
    const load = () =>
      void libraryItems(projectId).then((value) => {
        if (live) setItems(value)
      })
    load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.projectId !== projectId || update.field !== 'library') return
      itemsByProject.delete(projectId)
      load()
    })
    return () => {
      live = false
      unsubscribe()
    }
  }, [projectId])
  return items
}

/**
 * Nexus AI's proposed attachments for one drafted task, shown as pre-ticked
 * "Attach for agent" toggles. Unticking drops one; the main process records
 * the ticked ones on approval as `nexus-ai`, and only ever ids the draft
 * itself proposed.
 */
export function ProposedAttachments({
  projectId,
  proposed,
  selected,
  onChange,
  disabled
}: {
  projectId: string
  proposed: string[] | undefined
  selected: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}) {
  const items = useLibraryItems(projectId)
  if (!proposed || proposed.length === 0) return null
  return (
    // Review rows are often one big <label>; a click here must not toggle the row.
    <div
      className="nexus-proposed-attachments"
      aria-label="Attach for agent"
      onClick={(event) => event.stopPropagation()}
    >
      <span className="nexus-proposed-attachments-label">Attach for agent</span>
      {proposed.map((id) => {
        const item = items.find((candidate) => candidate.id === id)
        return (
          <label key={id} className="nexus-proposed-attachment">
            <input
              type="checkbox"
              checked={selected.includes(id)}
              disabled={disabled}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? proposed.filter(
                        (candidate) => candidate === id || selected.includes(candidate)
                      )
                    : selected.filter((candidate) => candidate !== id)
                )
              }
            />
            <span>
              {item ? `${KIND_LABEL[item.kind]} · ${item.title}` : 'Library item'}
              {item && (
                <span className="nexus-proposed-attachment-revision"> r{item.revision}</span>
              )}
            </span>
          </label>
        )
      })}
    </div>
  )
}
