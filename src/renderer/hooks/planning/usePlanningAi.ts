import { useState } from 'react'
import type {
  AIDecisionDraft,
  AIPlanningDraft,
  AIProjectBrief,
  AIWorkItemImprovement,
  PlanningGoal
} from '@shared/nexus-api'

/** Owns transient AI drafts, project-brief review state, and wizard selection. */
export function usePlanningAi() {
  const [agentPlanGoal, setAgentPlanGoal] = useState<PlanningGoal | null>(null)
  /** Library items the wizard was opened with ("Plan work from these"). */
  const [agentPlanSourceIds, setAgentPlanSourceIds] = useState<string[]>([])
  const [aiDraft, setAiDraft] = useState<AIPlanningDraft | null>(null)
  const [aiGoalTitle, setAiGoalTitle] = useState('')
  const [selectedSuggestions, setSelectedSuggestions] = useState<number[]>([])
  const [aiDecisionDraft, setAiDecisionDraft] = useState<AIDecisionDraft | null>(null)
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)
  const [briefTab, setBriefTab] = useState<'overview' | 'recommendations'>('overview')
  const [briefActionNotes, setBriefActionNotes] = useState<Record<string, string>>({})
  const [briefCreationDraft, setBriefCreationDraft] = useState<{
    actionId: string
    type: 'goal' | 'milestone'
  } | null>(null)
  const [aiWorkItemDraft, setAiWorkItemDraft] = useState<AIWorkItemImprovement | null>(null)
  const [aiImproveBusy, setAiImproveBusy] = useState(false)

  return {
    agentPlanGoal,
    setAgentPlanGoal,
    agentPlanSourceIds,
    setAgentPlanSourceIds,
    aiDraft,
    setAiDraft,
    aiGoalTitle,
    setAiGoalTitle,
    selectedSuggestions,
    setSelectedSuggestions,
    aiDecisionDraft,
    setAiDecisionDraft,
    projectBrief,
    setProjectBrief,
    briefTab,
    setBriefTab,
    briefActionNotes,
    setBriefActionNotes,
    briefCreationDraft,
    setBriefCreationDraft,
    aiWorkItemDraft,
    setAiWorkItemDraft,
    aiImproveBusy,
    setAiImproveBusy
  }
}
