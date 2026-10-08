import { useState } from 'react'
import { BRAND } from '@shared/brand'
import type { NexusWorkspaceComparison } from '@shared/nexus-api'
import { useConfirm } from '../ui'
import { t } from '@shared/i18n'

/**
 * Nexus private control vs the human checkout, plus the one-way import that
 * reconciles them. Shared by Planning's task queue and the project view so both
 * report the same boundary state from one implementation.
 */
export function useWorkspaceComparison(projectId: string | undefined) {
  const confirm = useConfirm()
  const [workspaceComparison, setWorkspaceComparison] = useState<NexusWorkspaceComparison | null>(
    null
  )
  const [workspaceComparisonBusy, setWorkspaceComparisonBusy] = useState(false)
  const [harnessError, setHarnessError] = useState<string | null>(null)

  const refreshWorkspaceComparison = async () => {
    if (!projectId) return
    setWorkspaceComparisonBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.getHarnessWorkspaceComparison(projectId)
      if (!result.ok) {
        setHarnessError(result.error)
        return
      }
      setWorkspaceComparison(result.value)
    } finally {
      setWorkspaceComparisonBusy(false)
    }
  }

  const importHumanCheckoutIntoControl = async () => {
    if (!projectId) return
    const canNormalizeLegacyImport =
      workspaceComparison?.relationship === 'ahead' &&
      workspaceComparison.ahead === 1 &&
      workspaceComparison.behind === 0 &&
      workspaceComparison.changedFiles === 0 &&
      workspaceComparison.humanRelationship === 'control-ahead'
    const ok = await confirm(
      canNormalizeLegacyImport
        ? {
            title: t('navigation:useWorkspaceComparison.lineUpCopyProject'),
            body: t('navigation:useWorkspaceComparison.removesOnlyExtraImport'),
            confirmLabel: t('navigation:useWorkspaceComparison.lineUpCopy')
          }
        : {
            title: t('navigation:useWorkspaceComparison.bringCommittedWorkInto'),
            body: t('navigation:useWorkspaceComparison.readsOnlyCommittedChanges'),
            confirmLabel: t('navigation:useWorkspaceComparison.bringCommittedWork')
          }
    )
    if (!ok) return
    setWorkspaceComparisonBusy(true)
    setHarnessError(null)
    try {
      const result = await window.nexusAPI.importHarnessHumanCheckout(projectId)
      if (!result.ok) {
        setHarnessError(result.error)
        return
      }
      setWorkspaceComparison(result.value)
    } finally {
      setWorkspaceComparisonBusy(false)
    }
  }

  return {
    workspaceComparison,
    setWorkspaceComparison,
    workspaceComparisonBusy,
    setWorkspaceComparisonBusy,
    harnessError,
    setHarnessError,
    refreshWorkspaceComparison,
    importHumanCheckoutIntoControl
  }
}
