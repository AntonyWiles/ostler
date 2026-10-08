import { useCallback, useEffect, useState } from 'react'
import type { ImportBatch, ImportSource } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { useNexus } from '../../../context/NexusContext'
import { useImportDialog } from '../../../components/import/useImportDialog'
import { useUndoImport } from '../../../hooks/useUndoImport'
import { absoluteTimeText, relativeTimeText } from '../../../ui/date-text'
import { Button, EmptyState } from '../../../ui'
import { FileInput } from '../../../ui/icons'
import { SettingsGroup } from '../settings-form'

const SOURCES: Record<ImportSource, string> = {
  csv: 'Spreadsheet (CSV)',
  trello: 'Trello board',
  package: `${BRAND.name} project`
}

/**
 * Settings › Data › Import (P6.1): import a file into any project or a new
 * one, and the history of imports, each with Undo import until it is undone.
 */
export function ImportGroup() {
  const { projects } = useNexus()
  const [batches, setBatches] = useState<ImportBatch[] | null>(null)
  const undoImport = useUndoImport()

  const load = useCallback(async () => {
    const result = await window.nexusAPI.listImportBatches()
    if (result.ok) setBatches(result.value)
  }, [])
  const importer = useImportDialog({ onImported: () => void load() })

  useEffect(() => {
    void load()
  }, [load])

  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? ''

  return (
    <SettingsGroup
      title="Import"
      description="Bring in tasks from a spreadsheet (CSV), a Trello board or an exported project. Export a project, or its tasks as CSV, from the project's More menu."
      actions={
        <Button icon={FileInput} onClick={() => importer.open({ kind: 'choose' })}>
          Import…
        </Button>
      }
    >
      {batches !== null && batches.length === 0 ? (
        <EmptyState
          icon={FileInput}
          title="No imports yet"
          description="Each import is listed here, and can be undone in one step."
        />
      ) : (
        <ul className="nexus-settings-project-list" aria-label="Import history">
          {(batches ?? []).map((batch) => (
            <li key={batch.id} className="nexus-settings-project">
              <div className="nexus-settings-project-text">
                <span className="nexus-settings-project-name">
                  {`${plural(batch.itemCount, 'task')} into ${projectName(batch.projectId)}`}
                </span>
                <span className="nexus-settings-project-folder">
                  {`${SOURCES[batch.source]} · ${batch.fileName} · `}
                  <time
                    dateTime={new Date(batch.createdAt).toISOString()}
                    title={absoluteTimeText(batch.createdAt)}
                  >
                    {relativeTimeText(batch.createdAt)}
                  </time>
                  {batch.undoneAt !== null ? ' · Undone' : ''}
                </span>
              </div>
              <div className="nexus-settings-project-actions">
                {batch.undoneAt === null && batch.itemCount > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void undoImport(batch.id, () => void load())}
                    aria-label={`Undo the import of ${batch.fileName}`}
                  >
                    Undo import
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {importer.dialog}
    </SettingsGroup>
  )
}
