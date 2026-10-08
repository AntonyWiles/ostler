import { useCallback, useEffect, useState } from 'react'
import type { DatabaseStats } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { formatBytes } from '../../../utils/format'
import { Button, useConfirm, useToast } from '../../../ui'
import { BackupsSection } from '../BackupsSection'
import { SettingsGroup, useSettings } from '../settings-form'
import { ImportGroup } from './ImportGroup'
import { t } from '@shared/i18n'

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
      title: t('settings:dataSection.deleteActivityOlderThan'),
      body: t('settings:dataSection.fileGitAgentActivity'),
      confirmLabel: t('settings:dataSection.deleteOldActivity2'),
      tone: 'danger'
    })
    if (!ok) return
    const result = await window.nexusAPI.pruneDatabase(30)
    if (result.ok) {
      toast({
        title: t('settings:dataSection.deletedOldActivityRecords', {
          deletedCount: result.value.deletedCount
        }),
        tone: 'success'
      })
      void load()
    } else {
      toast({
        title: t('settings:dataSection.couldntDeleteOldActivity'),
        body: result.error,
        tone: 'danger'
      })
    }
  }

  return (
    <>
      <SettingsGroup
        title={t('settings:dataSection.storage')}
        description={t('settings:dataSection.everythingStoresStaysComputer')}
        actions={
          <Button variant="danger" onClick={() => void prune()}>
            {t('settings:dataSection.deleteOldActivity')}
          </Button>
        }
      >
        <dl className="nexus-settings-stats">
          <Stat
            label={t('settings:dataSection.databaseSize')}
            value={stats ? formatBytes(stats.sizeBytes) : '…'}
          />
          <Stat
            label={t('settings:dataSection.fileActivityRecords')}
            value={stats?.watchEventCount ?? '…'}
          />
          <Stat
            label={t('settings:dataSection.gitActivityRecords')}
            value={stats?.gitEventCount ?? '…'}
          />
          <Stat
            label={t('settings:dataSection.aiConversations')}
            value={stats?.conversationCount ?? '…'}
          />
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
