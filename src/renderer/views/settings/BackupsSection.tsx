import { useCallback, useEffect, useState } from 'react'
import type { BackupEntry, BackupReason } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { formatBytes } from '../../utils/format'
import type { RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { Button, Switch, useConfirm, VisuallyHidden } from '../../ui'
import { CommittedNumberField, SettingsGroup } from './settings-form'

interface BackupsSectionProps {
  config: RendererConfig
  saveConfig(updates: RendererConfigUpdate): Promise<void>
}

const KIND_LABELS: Record<BackupReason, string> = {
  manual: 'Manual',
  scheduled: 'Automatic',
  'pre-restore': 'Before a restore',
  'pre-migration': 'Before an update'
}

/**
 * Settings › Data › Backups. Restore and delete ask first, through the
 * app's confirm dialog.
 */
export function BackupsSection({ config, saveConfig }: BackupsSectionProps) {
  const [backups, setBackups] = useState<BackupEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null)
  const confirm = useConfirm()

  const load = useCallback(async () => {
    const result = await window.nexusAPI.listBackups()
    if (result.ok) setBackups(result.value)
    else setMessage({ text: result.error, isError: true })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (work: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await work()
      setMessage(
        result.ok ? { text: done, isError: false } : { text: result.error!, isError: true }
      )
    } finally {
      setBusy(false)
      await load()
    }
  }

  const backUpNow = () => run(() => window.nexusAPI.createBackup(), 'Backup created.')
  const restore = async (id: string, date: string) => {
    const ok = await confirm({
      title: `Restore the backup from ${date}?`,
      body: `${BRAND.name} will restart. Your current data is saved first.`,
      confirmLabel: 'Restore backup',
      tone: 'danger'
    })
    if (ok)
      await run(() => window.nexusAPI.restoreBackup(id), `Restoring. ${BRAND.name} is restarting…`)
  }
  const remove = async (id: string, date: string) => {
    const ok = await confirm({
      title: `Delete the backup from ${date}?`,
      body: 'This cannot be undone.',
      confirmLabel: 'Delete backup',
      tone: 'danger'
    })
    if (ok) await run(() => window.nexusAPI.deleteBackup(id), 'Backup deleted.')
  }
  const openFolder = async () => {
    const result = await window.nexusAPI.openBackupsFolder()
    if (!result.ok) setMessage({ text: result.error, isError: true })
  }

  return (
    <SettingsGroup
      title="Backups"
      description={
        <>
          Backups hold your projects&apos; plans, Library, AI drafts and settings. Agent workspaces
          are not included. A backup&apos;s saved AI key only works for this Windows user on this
          PC.
        </>
      }
      actions={
        <>
          <Button disabled={busy} onClick={() => void backUpNow()}>
            Back up now
          </Button>
          <Button variant="ghost" onClick={() => void openFolder()}>
            Open backups folder
          </Button>
        </>
      }
    >
      <Switch
        label="Automatic backups"
        checked={config.backups.enabled}
        onChange={(event) => void saveConfig({ backups: { enabled: event.target.checked } })}
      />
      <CommittedNumberField
        label="Automatic backups to keep"
        min={1}
        max={100}
        value={config.backups.keep}
        disabled={!config.backups.enabled}
        onCommit={(keep) => void saveConfig({ backups: { keep } })}
      />

      {message && (
        <p
          className={message.isError ? 'nexus-settings-error' : 'nexus-settings-hint'}
          role="status"
        >
          {message.text}
        </p>
      )}

      {backups === null ? (
        <p className="nexus-settings-hint">Loading backups…</p>
      ) : backups.length === 0 ? (
        <p className="nexus-settings-hint">No backups yet.</p>
      ) : (
        <table className="nexus-settings-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Kind</th>
              <th scope="col">Size</th>
              <th scope="col">
                <VisuallyHidden>Actions</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {backups.map((backup) => {
              const date = new Date(backup.createdAt).toLocaleString()
              return (
                <tr key={backup.id}>
                  <td>{date}</td>
                  <td>{KIND_LABELS[backup.reason]}</td>
                  <td>{formatBytes(backup.sizeBytes)}</td>
                  <td className="nexus-settings-table-actions">
                    <Button
                      size="sm"
                      disabled={busy || backup.restoreBlockedReason !== null}
                      disabledReason={backup.restoreBlockedReason ?? undefined}
                      aria-label={`Restore backup from ${date}`}
                      onClick={() => void restore(backup.id, date)}
                    >
                      Restore…
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Delete backup from ${date}`}
                      onClick={() => void remove(backup.id, date)}
                    >
                      Delete…
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </SettingsGroup>
  )
}
