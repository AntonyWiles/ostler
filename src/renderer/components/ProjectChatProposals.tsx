import { useState } from 'react'
import {
  proposalTitle,
  toGoalInput,
  toMilestoneInput,
  toWorkItemInput,
  type ChatProposal
} from '@shared/nexus-api'

/** What the project already tracks, lower-cased, so a suggestion is not added twice. */
export interface TrackedPlanning {
  goals: Set<string>
  /** Lower-cased milestone name -> id, also used to attach a proposed task. */
  milestones: Map<string, string>
  workItems: Set<string>
}

export const EMPTY_TRACKED_PLANNING: TrackedPlanning = {
  goals: new Set(),
  milestones: new Map(),
  workItems: new Set()
}

const KIND_LABEL: Record<ChatProposal['type'], string> = {
  goal: 'Goal',
  milestone: 'Milestone',
  work_item: 'Task'
}

function isTracked(proposal: ChatProposal, tracked: TrackedPlanning): boolean {
  const title = proposalTitle(proposal).toLowerCase()
  if (proposal.type === 'goal') return tracked.goals.has(title)
  if (proposal.type === 'milestone') return tracked.milestones.has(title)
  return tracked.workItems.has(title)
}

type CardState = 'idle' | 'adding' | 'added' | 'dismissed'

/**
 * The chat's suggestions, as cards. Nothing is created until Add is pressed,
 * and Add goes through the same planning IPC as the Planning view's own
 * "new" buttons -- the model has no path to create a record itself.
 */
export function ProposalCards({
  projectId,
  proposals,
  tracked,
  onAdded
}: {
  projectId: string
  proposals: ChatProposal[]
  tracked: TrackedPlanning
  onAdded: () => void
}) {
  const [states, setStates] = useState<Record<string, CardState>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})

  const keyOf = (proposal: ChatProposal) =>
    `${proposal.type}:${proposalTitle(proposal).toLowerCase()}`
  const setState = (key: string, state: CardState) =>
    setStates((previous) => ({ ...previous, [key]: state }))

  const add = async (proposal: ChatProposal) => {
    const key = keyOf(proposal)
    setState(key, 'adding')
    setErrors((previous) => {
      const rest = { ...previous }
      delete rest[key]
      return rest
    })
    try {
      let result
      if (proposal.type === 'goal') {
        result = await window.nexusAPI.createPlanningGoal(projectId, toGoalInput(proposal))
      } else if (proposal.type === 'milestone') {
        result = await window.nexusAPI.createPlanningMilestone(
          projectId,
          toMilestoneInput(proposal)
        )
      } else {
        const milestoneId = proposal.milestone
          ? (tracked.milestones.get(proposal.milestone.toLowerCase()) ?? null)
          : null
        result = await window.nexusAPI.createPlanningWorkItem(
          projectId,
          toWorkItemInput(proposal, milestoneId)
        )
      }
      if (result.ok) {
        setState(key, 'added')
        onAdded()
      } else {
        setState(key, 'idle')
        setErrors((previous) => ({ ...previous, [key]: result.error }))
      }
    } catch (error) {
      setState(key, 'idle')
      setErrors((previous) => ({
        ...previous,
        [key]: error instanceof Error ? error.message : String(error)
      }))
    }
  }

  const visible = proposals.filter((proposal) => states[keyOf(proposal)] !== 'dismissed')
  if (visible.length === 0) return null

  return (
    <div className="nexus-chat-proposals" aria-label="Suggested planning records">
      {visible.map((proposal) => {
        const key = keyOf(proposal)
        const state = states[key] ?? 'idle'
        const alreadyThere = state === 'added' || isTracked(proposal, tracked)
        const detail = proposal.type === 'work_item' ? proposal.description : proposal.outcome
        return (
          <div key={key} className="nexus-chat-proposal">
            <div className="nexus-chat-proposal-main">
              <span className="nexus-chat-proposal-kind">{KIND_LABEL[proposal.type]}</span>
              <strong>{proposalTitle(proposal)}</strong>
              {detail && <p>{detail}</p>}
              <small>
                {proposal.type === 'work_item' &&
                  `${proposal.priority} priority${proposal.milestone ? ` · ${proposal.milestone}` : ''} · added to the backlog, not queued for agents`}
                {proposal.type === 'milestone' &&
                  [
                    proposal.targetDate && `target ${proposal.targetDate}`,
                    ...proposal.successCriteria
                  ]
                    .filter(Boolean)
                    .join(' · ')}
              </small>
              {errors[key] && (
                <span className="nexus-chat-proposal-error" role="alert">
                  {errors[key]}
                </span>
              )}
            </div>
            <div className="nexus-chat-proposal-actions">
              {alreadyThere ? (
                <span className="nexus-chat-proposal-done">
                  {state === 'added' ? 'Added' : 'Already in Planning'}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={state === 'adding'}
                    onClick={() => void add(proposal)}
                  >
                    {state === 'adding' ? 'Adding…' : 'Add'}
                  </button>
                  <button
                    type="button"
                    className="nexus-chat-proposal-dismiss"
                    disabled={state === 'adding'}
                    onClick={() => setState(key, 'dismissed')}
                  >
                    Dismiss
                  </button>
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
