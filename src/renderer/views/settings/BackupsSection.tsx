import { useCallback, useEffect, useState } from 'react'
import type { BackupEntry, BackupReason } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { formatBytes } from '../../utils/format'
import { ToggleSetting, type ConfigPanelProps } from './SettingsPanels'

const KIND_LABELS: Record<BackupReason, string> = {
  manual: 'Manual',
  scheduled: 'Automatic',
  'pre-restore': 'Before a restore',
  'pre-migration': 'Before an update'
}

type Pending = { id: string; action: 'restore' | 'delete' } | null

/**
 * Settings › Database › Backups. Restore and delete ask in the page, with a
 * second click, rather than through a native dialog.
 */
export function BackupsSection({ config, saveConfig }: ConfigPanelProps) {
  const [backups, setBackups] = useState<BackupEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null)
  const [pending, setPending] = useState<Pending>(null)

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
      setPending(null)
      await load()
    }
  }

  const backUpNow = () => run(() => window.nexusAPI.createBackup(), 'Backup created.')
  const restore = (id: string) =>
    run(() => window.nexusAPI.restoreBackup(id), `Restoring. ${BRAND.name} is restarting…`)
  const remove = (id: string) => run(() => window.nexusAPI.deleteBackup(id), 'Backup deleted.')
  const openFolder = async () => {
    const result = await window.nexusAPI.openBackupsFolder()
    if (!result.ok) setMessage({ text: result.error, isError: true })
  }

  return (
    <div className="nexus-settings-section nexus-settings-backups">
      <h2>Backups</h2>
      <p className="nexus-settings-backups-note">
        Backups hold your projects&apos; plans, Library, AI drafts and settings. Agent workspaces
        are not included. A backup&apos;s saved AI key only works for this Windows user on this PC.
      </p>

      <ToggleSetting
        label="Automatic backups"
        checked={config.backups.enabled}
        onChange={(enabled) => void saveConfig({ backups: { enabled } })}
      />
      <div className="nexus-settings-form-group">
        <label htmlFor="nexus-backups-keep">Automatic backups to keep</label>
        <input
          id="nexus-backups-keep"
          type="number"
          min={1}
          max={100}
          value={config.backups.keep}
          disabled={!config.backups.enabled}
          onChange={(event) => {
            const keep = parseInt(event.target.value, 10)
            if (Number.isFinite(keep)) void saveConfig({ backups: { keep } })
          }}
        />
      </div>

      <div className="nexus-settings-db-actions">
        <button
          type="button"
          className="nexus-settings-btn-secondary"
          disabled={busy}
          onClick={() => void backUpNow()}
        >
          Back up now
        </button>
        <button
          type="button"
          className="nexus-settings-btn-secondary"
          onClick={() => void openFolder()}
        >
          Open backups folder
        </button>
      </div>

      {message && (
        <p
          className={
            message.isError ? 'nexus-settings-config-error' : 'nexus-settings-config-notice'
          }
          role="status"
        >
          {message.text}
        </p>
      )}

      {backups === null ? (
        <p className="nexus-settings-backups-empty">Loading backups…</p>
      ) : backups.length === 0 ? (
        <p className="nexus-settings-backups-empty">No backups yet.</p>
      ) : (
        <table className="nexus-settings-backups-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Kind</th>
              <th scope="col">Size</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((backup) => {
              const date = new Date(backup.createdAt).toLocaleString()
              const asking = pending?.id === backup.id ? pending.action : null
              return (
                <tr key={backup.id}>
                  <td>{date}</td>
                  <td>{KIND_LABELS[backup.reason]}</td>
                  <td>{formatBytes(backup.sizeBytes)}</td>
                  <td className="nexus-settings-backups-actions">
                    {asking === 'restore' ? (
                      <span className="nexus-settings-backups-confirm" role="group">
                        <span>
                          Restore this backup? {BRAND.name} will restart. Your current data is saved
                          first.
                        </span>
                        <button
                          type="button"
                          className="nexus-settings-btn-danger"
                          disabled={busy}
                          onClick={() => void restore(backup.id)}
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          className="nexus-settings-btn-secondary"
                          onClick={() => setPending(null)}
                        >
                          Cancel
                        </button>
                      </span>
                    ) : asking === 'delete' ? (
                      <span className="nexus-settings-backups-confirm" role="group">
                        <span>Delete this backup? This cannot be undone.</span>
                        <button
                          type="button"
                          className="nexus-settings-btn-danger"
                          disabled={busy}
                          onClick={() => void remove(backup.id)}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="nexus-settings-btn-secondary"
                          onClick={() => setPending(null)}
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="nexus-settings-btn-secondary"
                          disabled={busy || backup.restoreBlockedReason !== null}
                          title={backup.restoreBlockedReason ?? undefined}
                          aria-label={`Restore backup from ${date}`}
                          onClick={() => setPending({ id: backup.id, action: 'restore' })}
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          className="nexus-settings-btn-secondary"
                          disabled={busy}
                          aria-label={`Delete backup from ${date}`}
                          onClick={() => setPending({ id: backup.id, action: 'delete' })}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
