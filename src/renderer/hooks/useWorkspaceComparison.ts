import { useState } from 'react'
import type { NexusWorkspaceComparison } from '@shared/nexus-api'

/**
 * Nexus private control vs the human checkout, plus the one-way import that
 * reconciles them. Shared by Planning's task queue and the project view so both
 * report the same boundary state from one implementation.
 */
export function useWorkspaceComparison(projectId: string | undefined) {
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
    if (
      !confirm(
        canNormalizeLegacyImport
          ? 'Align Nexus private control with your latest commit?\n\nThis removes only the redundant, content-identical import merge from Nexus control. It never touches your checkout.'
          : 'Import committed work from your human checkout into Nexus private control?\n\nThis reads only committed changes, never touches your checkout, and may stop if Nexus control has a merge conflict.'
      )
    )
      return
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
