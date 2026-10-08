import { useState } from 'react'
import { BRAND } from '@shared/brand'
import type { NexusWorkspaceComparison } from '@shared/nexus-api'
import { useConfirm } from '../ui'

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
            title: `Line up the ${BRAND.name} copy of your project with your latest commit?`,
            body: `This removes only an extra import commit that changes nothing from the ${BRAND.name} copy. It never touches your folder.`,
            confirmLabel: `Line up the ${BRAND.name} copy`
          }
        : {
            title: `Bring your committed work into the ${BRAND.name} copy of your project?`,
            body: `This reads only committed changes and never touches your folder. It stops if your work conflicts with the ${BRAND.name} copy.`,
            confirmLabel: 'Bring in committed work'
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
