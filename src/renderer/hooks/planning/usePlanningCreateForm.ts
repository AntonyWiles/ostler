import { useState } from 'react'
import type { PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'

export type CreateMode = 'goal' | 'milestone' | 'work-item' | 'decision' | null

const today = () => new Date().toISOString().slice(0, 10)

/**
 * The create dialog's state: which kind of record it is creating, every
 * field of its form, and the project-brief recommendation it was opened
 * from, if any. State only -- saving is `useWorkItemActions`'s
 * `createPlanningRecord`. Depends on nothing.
 */
export function usePlanningCreateForm() {
  const [createMode, setCreateMode] = useState<CreateMode>(null)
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
  const [decisionDate, setDecisionDate] = useState(today)
  const [decisionLinkedWorkItemIds, setDecisionLinkedWorkItemIds] = useState<string[]>([])
  /** The approved brief recommendation this goal or milestone is being created from. */
  const [briefCreationDraft, setBriefCreationDraft] = useState<{
    actionId: string
    type: 'goal' | 'milestone'
  } | null>(null)

  const resetCreateForm = () => {
    setGoalTitle('')
    setGoalOutcome('')
    setMilestoneName('')
    setMilestoneOutcome('')
    setMilestoneGoalId('')
    setMilestoneTargetDate('')
    setItemTitle('')
    setItemDescription('')
    setItemStatus('backlog')
    setItemPriority('medium')
    setItemMilestoneId('')
    setItemLabels('')
    setItemCriteria('')
    setItemAutoQueue(false)
    setDecisionTitle('')
    setDecisionContext('')
    setDecisionBody('')
    setDecisionAlternatives('')
    setDecisionConsequences('')
    setDecisionDate(today())
    setDecisionLinkedWorkItemIds([])
  }

  const closeCreate = () => {
    setCreateMode(null)
    setBriefCreationDraft(null)
    resetCreateForm()
  }

  const openWorkItemCreate = (status: PlanningWorkItemStatus = 'backlog', milestoneId = '') => {
    setItemStatus(status)
    setItemMilestoneId(milestoneId)
    setCreateMode('work-item')
  }

  return {
    createMode,
    setCreateMode,
    closeCreate,
    openWorkItemCreate,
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
    internal: { resetCreateForm, briefCreationDraft, setBriefCreationDraft }
  }
}

export type PlanningCreateForm = ReturnType<typeof usePlanningCreateForm>
