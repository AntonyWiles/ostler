import { useCallback, useEffect, useState } from 'react'
import type { DatabaseStats } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { formatBytes } from '../../../utils/format'
import { Button, useConfirm, useToast } from '../../../ui'
import { BackupsSection } from '../BackupsSection'
import { SettingsGroup, useSettings } from '../settings-form'
import { ImportGroup } from './ImportGroup'

/** Settings › Data: how much is stored, pruning old activity, imports (P6.1) and backups (P1.1). */
export function DataSection() {
  const { config, saveConfig } = useSettings()
  const confirm = useConfirm()
  const { toast } = useToast()
  const [stats, setStats] = useState<DatabaseStats | null>(null)

  const load = useCallback(async () => {
    const result = await window.nexusAPI.getDatabaseStats()
    if (result.ok) setStats(result.value)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const prune = async () => {
    const ok = await confirm({
      title: 'Delete activity older than 30 days?',
      body: 'File, Git and agent activity older than 30 days is deleted for good. Your tasks, Library and decisions are kept.',
      confirmLabel: 'Delete old activity',
      tone: 'danger'
    })
    if (!ok) return
    const result = await window.nexusAPI.pruneDatabase(30)
    if (result.ok) {
      toast({
        title: `Deleted ${result.value.deletedCount} old activity records`,
        tone: 'success'
      })
      void load()
    } else {
      toast({ title: "Couldn't delete old activity", body: result.error, tone: 'danger' })
    }
  }

  return (
    <>
      <SettingsGroup
        title="Storage"
        description={`Everything ${BRAND.name} stores stays on this computer.`}
        actions={
          <Button variant="danger" onClick={() => void prune()}>
            Delete old activity…
          </Button>
        }
      >
        <dl className="nexus-settings-stats">
          <Stat label="Database size" value={stats ? formatBytes(stats.sizeBytes) : '…'} />
          <Stat label="File activity records" value={stats?.watchEventCount ?? '…'} />
          <Stat label="Git activity records" value={stats?.gitEventCount ?? '…'} />
          <Stat label="AI conversations" value={stats?.conversationCount ?? '…'} />
        </dl>
      </SettingsGroup>
      <ImportGroup />
      <BackupsSection config={config} saveConfig={saveConfig} />
    </>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="nexus-settings-stat">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}
