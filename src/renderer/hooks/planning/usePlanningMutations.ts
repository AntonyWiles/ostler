import { useState } from 'react'
import type { PlanningDecision, PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'

/** Owns controlled form state for planning record creation and editing. */
export function usePlanningMutations() {
  const [goalTitle, setGoalTitle] = useState('')
  const [goalOutcome, setGoalOutcome] = useState('')
  const [milestoneName, setMilestoneName] = useState('')
  const [milestoneOutcome, setMilestoneOutcome] = useState('')
  const [milestoneGoalId, setMilestoneGoalId] = useState('')
  const [milestoneTargetDate, setMilestoneTargetDate] = useState('')
  const [itemTitle, setItemTitle] = useState('')
  const [itemDescription, setItemDescription] = useState('')
  const [itemStatus, setItemStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [itemPriority, setItemPriority] = useState<PlanningPriority>('medium')
  const [itemMilestoneId, setItemMilestoneId] = useState('')
  const [itemLabels, setItemLabels] = useState('')
  const [itemCriteria, setItemCriteria] = useState('')
  const [itemAutoQueue, setItemAutoQueue] = useState(false)
  const [decisionTitle, setDecisionTitle] = useState('')
  const [decisionContext, setDecisionContext] = useState('')
  const [decisionBody, setDecisionBody] = useState('')
  const [decisionAlternatives, setDecisionAlternatives] = useState('')
  const [decisionConsequences, setDecisionConsequences] = useState('')
  const [decisionDate, setDecisionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [decisionLinkedWorkItemIds, setDecisionLinkedWorkItemIds] = useState<string[]>([])
  const [editingDecision, setEditingDecision] = useState<PlanningDecision | null>(null)
  const [editDecisionTitle, setEditDecisionTitle] = useState('')
  const [editDecisionContext, setEditDecisionContext] = useState('')
  const [editDecisionBody, setEditDecisionBody] = useState('')
  const [editDecisionAlternatives, setEditDecisionAlternatives] = useState('')
  const [editDecisionConsequences, setEditDecisionConsequences] = useState('')
  const [editDecisionDate, setEditDecisionDate] = useState('')
  const [editDecisionLinkedWorkItemIds, setEditDecisionLinkedWorkItemIds] = useState<string[]>([])
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editStatus, setEditStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [editPriority, setEditPriority] = useState<PlanningPriority>('medium')
  const [editMilestoneId, setEditMilestoneId] = useState('')
  const [editTargetDate, setEditTargetDate] = useState('')
  const [editLabels, setEditLabels] = useState('')
  const [editCriteria, setEditCriteria] = useState('')
  const [editDependencyIds, setEditDependencyIds] = useState<string[]>([])
  const [editAutoQueue, setEditAutoQueue] = useState(false)
  const [editSubtaskPhaseNumber, setEditSubtaskPhaseNumber] = useState<number | null>(null)
  const [editSubtaskPhaseName, setEditSubtaskPhaseName] = useState('')

  return {
    goalTitle,
    setGoalTitle,
    goalOutcome,
    setGoalOutcome,
    milestoneName,
    setMilestoneName,
    milestoneOutcome,
    setMilestoneOutcome,
    milestoneGoalId,
    setMilestoneGoalId,
    milestoneTargetDate,
    setMilestoneTargetDate,
    itemTitle,
    setItemTitle,
    itemDescription,
    setItemDescription,
    itemStatus,
    setItemStatus,
    itemPriority,
    setItemPriority,
    itemMilestoneId,
    setItemMilestoneId,
    itemLabels,
    setItemLabels,
    itemCriteria,
    setItemCriteria,
    itemAutoQueue,
    setItemAutoQueue,
    decisionTitle,
    setDecisionTitle,
    decisionContext,
    setDecisionContext,
    decisionBody,
    setDecisionBody,
    decisionAlternatives,
    setDecisionAlternatives,
    decisionConsequences,
    setDecisionConsequences,
    decisionDate,
    setDecisionDate,
    decisionLinkedWorkItemIds,
    setDecisionLinkedWorkItemIds,
    editingDecision,
    setEditingDecision,
    editDecisionTitle,
    setEditDecisionTitle,
    editDecisionContext,
    setEditDecisionContext,
    editDecisionBody,
    setEditDecisionBody,
    editDecisionAlternatives,
    setEditDecisionAlternatives,
    editDecisionConsequences,
    setEditDecisionConsequences,
    editDecisionDate,
    setEditDecisionDate,
    editDecisionLinkedWorkItemIds,
    setEditDecisionLinkedWorkItemIds,
    editTitle,
    setEditTitle,
    editDescription,
    setEditDescription,
    editStatus,
    setEditStatus,
    editPriority,
    setEditPriority,
    editMilestoneId,
    setEditMilestoneId,
    editTargetDate,
    setEditTargetDate,
    editLabels,
    setEditLabels,
    editCriteria,
    setEditCriteria,
    editDependencyIds,
    setEditDependencyIds,
    editAutoQueue,
    setEditAutoQueue,
    editSubtaskPhaseNumber,
    setEditSubtaskPhaseNumber,
    editSubtaskPhaseName,
    setEditSubtaskPhaseName
  }
}
