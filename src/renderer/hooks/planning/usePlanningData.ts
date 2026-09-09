import { useState } from 'react'
import type {
  PlanningAggregateMetrics,
  PlanningBoardPreset,
  PlanningDecision,
  PlanningGoal,
  PlanningMilestone,
  PlanningWipLimits,
  PlanningWorkItem
} from '@shared/nexus-api'

/** Owns loaded planning records and server-derived planning metrics. */
export function usePlanningData() {
  const [goals, setGoals] = useState<PlanningGoal[]>([])
  const [milestones, setMilestones] = useState<PlanningMilestone[]>([])
  const [workItems, setWorkItems] = useState<PlanningWorkItem[]>([])
  const [projectMetrics, setProjectMetrics] = useState<PlanningAggregateMetrics | null>(null)
  /**
   * When each work item last changed status, which is all the board actually
   * reads: it colours a card by how long it has sat where it is. Holding the
   * whole transition history here meant fetching every item's history, one
   * request per item, to use the last timestamp of each.
   */
  const [lastStatusChangeAt, setLastStatusChangeAt] = useState<Map<string, number>>(new Map())
  const [decisions, setDecisions] = useState<PlanningDecision[]>([])
  const [wipLimits, setWipLimits] = useState<PlanningWipLimits>({})
  const [boardPresets, setBoardPresets] = useState<PlanningBoardPreset[]>([])

  return {
    goals,
    setGoals,
    milestones,
    setMilestones,
    workItems,
    setWorkItems,
    projectMetrics,
    setProjectMetrics,
    lastStatusChangeAt,
    setLastStatusChangeAt,
    decisions,
    setDecisions,
    wipLimits,
    setWipLimits,
    boardPresets,
    setBoardPresets
  }
}
