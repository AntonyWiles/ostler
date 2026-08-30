import { useState } from 'react'
import type { HarnessProjectState, HarnessSessionDiff } from '@shared/nexus-api'

/** Owns planning-view state for harness workspace inspection and handoff feedback. */
export function useHarnessWorkspaceActions() {
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null)
  const [sessionDiff, setSessionDiff] = useState<HarnessSessionDiff | null>(null)
  const [sessionDiffLoading, setSessionDiffLoading] = useState(false)
  const [handoffCopied, setHandoffCopied] = useState(false)

  return {
    harnessState,
    setHarnessState,
    sessionDiff,
    setSessionDiff,
    sessionDiffLoading,
    setSessionDiffLoading,
    handoffCopied,
    setHandoffCopied
  }
}
