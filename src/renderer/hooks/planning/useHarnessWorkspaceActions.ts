import { useState } from 'react'
import type {
  HarnessProjectState,
  HarnessSessionDiff,
  PlanningBlockerWithWorkItem
} from '@shared/nexus-api'

/** Owns planning-view state for harness workspace inspection and handoff feedback. */
export function useHarnessWorkspaceActions() {
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null)
  const [sessionDiff, setSessionDiff] = useState<HarnessSessionDiff | null>(null)
  const [sessionDiffLoading, setSessionDiffLoading] = useState(false)
  /**
   * The work item whose agent handoff was just copied, not merely "something
   * was copied": every board card renders this same control, so a single
   * boolean ticked the confirmation on all of them at once.
   */
  const [handoffCopiedId, setHandoffCopiedId] = useState<string | null>(null)
  /** Open agent-reported blockers for the project, so a board card can say it. */
  const [openBlockers, setOpenBlockers] = useState<PlanningBlockerWithWorkItem[]>([])

  return {
    harnessState,
    setHarnessState,
    sessionDiff,
    setSessionDiff,
    sessionDiffLoading,
    setSessionDiffLoading,
    handoffCopiedId,
    setHandoffCopiedId,
    openBlockers,
    setOpenBlockers
  }
}
