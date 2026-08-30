import { useState } from 'react'
import type {
  PlanningAggregateMetrics,
  PlanningBoardPreset,
  PlanningDecision,
  PlanningGoal,
  PlanningMilestone,
  PlanningStatusTransition,
  PlanningWipLimits,
  PlanningWorkItem
} from '@shared/nexus-api'

/** Owns loaded planning records and server-derived planning metrics. */
export function usePlanningData() {
  const [goals, setGoals] = useState<PlanningGoal[]>([])
  const [milestones, setMilestones] = useState<PlanningMilestone[]>([])
  const [workItems, setWorkItems] = useState<PlanningWorkItem[]>([])
  const [projectMetrics, setProjectMetrics] = useState<PlanningAggregateMetrics | null>(null)
  const [statusTransitions, setStatusTransitions] = useState<
    Map<string, PlanningStatusTransition[]>
  >(new Map())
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
    statusTransitions,
    setStatusTransitions,
    decisions,
    setDecisions,
    wipLimits,
    setWipLimits,
    boardPresets,
    setBoardPresets
  }
}
