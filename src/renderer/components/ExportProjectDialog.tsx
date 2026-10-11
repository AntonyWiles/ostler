import { useState } from 'react'
import type { RendererProject } from '@shared/nexus-api'
import { Button, Checkbox, Dialog, useToast } from '../ui'
import './ExportProjectDialog.css'
import { t } from '@shared/i18n'

/**
 * "Export project…" (P6.1): one `<project>.nexus-project` file (a zip, D29)
 * holding `project.json` and the Library's files, which imports back as a
 * new project. Comments travel if chosen.
 */
export function ExportProjectDialog({
  project,
  onClose
}: {
  project: RendererProject
  onClose: () => void
}) {
  const { toast } = useToast()
  const [comments, setComments] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    const result = await window.nexusAPI.exportProject(project.id, { comments })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!result.value) return
    toast({
      title: t('data:exportProjectDialog.exported', { projectName: project.name }),
      body: result.value,
      tone: 'success'
    })
    onClose()
  }

  return (
    <Dialog
      open
      size="sm"
      title={t('data:exportProjectDialog.export', { projectName: project.name })}
      description={t('data:exportProjectDialog.oneFileCanKeepShare')}
      onClose={onClose}
      canDismiss={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('data:exportProjectDialog.cancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {t('data:exportProjectDialog.chooseWhere')}
          </Button>
        </>
      }
    >
      <div className="nexus-export-project">
        <p>{t('data:exportProjectDialog.tasksMilestonesGoalsLabels')}</p>
        <Checkbox
          label={t('data:exportProjectDialog.includeComments')}
          checked={comments}
          onChange={(event) => setComments(event.target.checked)}
          data-autofocus
        />
        {error && (
          <p className="ui-field__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
