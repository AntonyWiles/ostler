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
import { t } from '@shared/i18n'

const SOURCES: Record<ImportSource, string> = {
  get csv() {
    return t('settings:importGroup.spreadsheetCsv')
  },
  get trello() {
    return t('settings:importGroup.trelloBoard')
  },
  get package() {
    return t('settings:importGroup.project')
  }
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
      title={t('settings:importGroup.import')}
      description={t('settings:importGroup.bringTasksSpreadsheetCsv')}
      actions={
        <Button icon={FileInput} onClick={() => importer.open({ kind: 'choose' })}>
          {t('settings:importGroup.import2')}
        </Button>
      }
    >
      {batches !== null && batches.length === 0 ? (
        <EmptyState
          icon={FileInput}
          title={t('settings:importGroup.noImportsYet')}
          description={t('settings:importGroup.eachImportListedHere')}
        />
      ) : (
        <ul
          className="nexus-settings-project-list"
          aria-label={t('settings:importGroup.importHistory')}
        >
          {(batches ?? []).map((batch) => (
            <li key={batch.id} className="nexus-settings-project">
              <div className="nexus-settings-project-text">
                <span className="nexus-settings-project-name">
                  {t('settings:importGroup.tasksInto', {
                    count: batch.itemCount,
                    projectName: projectName(batch.projectId)
                  })}
                </span>
                <span className="nexus-settings-project-folder">
                  {`${SOURCES[batch.source]} · ${batch.fileName} · `}
                  <time
                    dateTime={new Date(batch.createdAt).toISOString()}
                    title={absoluteTimeText(batch.createdAt)}
                  >
                    {relativeTimeText(batch.createdAt)}
                  </time>
                  {batch.undoneAt !== null ? t('settings:importGroup.undone') : ''}
                </span>
              </div>
              <div className="nexus-settings-project-actions">
                {batch.undoneAt === null && batch.itemCount > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void undoImport(batch.id, () => void load())}
                    aria-label={t('settings:importGroup.undoImport2', { fileName: batch.fileName })}
                  >
                    {t('settings:importGroup.undoImport')}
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
