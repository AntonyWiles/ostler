import { useEffect, useState } from 'react'
import type { AILibraryGoalProposal, LibraryItem, PlanningGoal } from '@shared/nexus-api'
import { ModalBackdrop } from '../../../components/ModalBackdrop'

interface LibraryPlanWorkModalProps {
  projectId: string
  /** The Library selection, in selection order. */
  items: LibraryItem[]
  onClose(): void
  /** The goal to plan, created or picked, with the AI-readable selection. */
  onReady(goal: PlanningGoal, sourceIds: string[]): void
}

/**
 * "Plan work from these": one AI call proposes a goal from the selection. The
 * human edits it or picks an existing goal; the goal is created only when they
 * confirm, and then the Agent Plan wizard opens with the selection as sources.
 */
export function LibraryPlanWorkModal({
  projectId,
  items,
  onClose,
  onReady
}: LibraryPlanWorkModalProps) {
  const readable = items.filter((item) => item.aiAccess !== 'human-only' && !item.archivedAt)
  const skipped = items.length - readable.length
  const [goals, setGoals] = useState<PlanningGoal[]>([])
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [existingId, setExistingId] = useState('')
  const [proposal, setProposal] = useState<AILibraryGoalProposal | null>(null)
  const [title, setTitle] = useState('')
  const [outcome, setOutcome] = useState('')
  const [proposing, setProposing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getPlanningGoals(projectId).then((result) => {
      if (!result.ok) return
      const active = result.value.filter((goal) => goal.status === 'active')
      setGoals(active)
      if (active[0]) setExistingId(active[0].id)
    })
  }, [projectId])

  const propose = async () => {
    setProposing(true)
    setError(null)
    try {
      const result = await window.nexusAPI.proposeAIGoalFromLibrary(
        projectId,
        readable.map((item) => item.id)
      )
      if (!result.ok) {
        setError(result.error)
        return
      }
      setProposal(result.value)
      setTitle(result.value.title)
      setOutcome(result.value.outcome)
    } finally {
      setProposing(false)
    }
  }

  // One call when the dialog opens; the human can ask again.
  useEffect(() => {
    if (readable.length > 0) void propose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const confirm = async () => {
    const sourceIds = readable.map((item) => item.id)
    if (mode === 'existing') {
      const goal = goals.find((candidate) => candidate.id === existingId)
      if (goal) onReady(goal, sourceIds)
      return
    }
    if (!title.trim()) {
      setError('Give the goal a title.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = await window.nexusAPI.createPlanningGoal(projectId, {
        title: title.trim(),
        outcome: outcome.trim()
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      onReady(result.value, sourceIds)
    } finally {
      setSaving(false)
    }
  }

  const busy = proposing || saving
  const canConfirm =
    readable.length > 0 &&
    !busy &&
    (mode === 'existing' ? Boolean(existingId) : Boolean(title.trim()))

  return (
    <ModalBackdrop className="nexus-library-modal-backdrop" onClose={onClose} canDismiss={!busy}>
      <form
        className="nexus-library-modal nexus-library-plan-modal nexus-project-detail-card"
        role="dialog"
        aria-label="Plan work from these"
        onSubmit={(event) => {
          event.preventDefault()
          void confirm()
        }}
      >
        <div className="nexus-project-task-kicker">PLAN WORK FROM THESE</div>
        <ul className="nexus-library-links">
          {items.map((item) => (
            <li key={item.id}>
              {item.title}
              {item.aiAccess === 'human-only' && (
                <span className="badge badge-warning">not read by AI</span>
              )}
            </li>
          ))}
        </ul>
        {skipped > 0 && (
          <p className="nexus-library-muted">
            {skipped} human-only or archived item{skipped === 1 ? ' is' : 's are'} never sent to
            Nexus AI and will be left out.
          </p>
        )}

        <div className="nexus-library-segmented" role="radiogroup" aria-label="Goal">
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'new'}
            className={mode === 'new' ? 'active' : ''}
            onClick={() => setMode('new')}
          >
            Proposed goal
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'existing'}
            className={mode === 'existing' ? 'active' : ''}
            onClick={() => setMode('existing')}
            disabled={goals.length === 0}
          >
            Existing goal
          </button>
        </div>

        {mode === 'new' ? (
          <>
            <label className="nexus-library-field">
              <span className="nexus-library-field-label">Title</span>
              <input
                type="text"
                value={title}
                maxLength={200}
                disabled={proposing}
                placeholder={proposing ? 'Nexus AI is proposing a goal…' : 'Goal title'}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="nexus-library-field">
              <span className="nexus-library-field-label">Outcome</span>
              <textarea
                rows={3}
                value={outcome}
                disabled={proposing}
                onChange={(event) => setOutcome(event.target.value)}
              />
            </label>
            {proposal?.warnings.map((warning, index) => (
              <p key={index} className="nexus-library-muted">
                {warning}
              </p>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-ai"
              onClick={() => void propose()}
              disabled={busy || readable.length === 0}
            >
              {proposing ? 'Proposing…' : 'Propose again'}
            </button>
          </>
        ) : (
          <label className="nexus-library-field">
            <span className="nexus-library-field-label">Goal</span>
            <select value={existingId} onChange={(event) => setExistingId(event.target.value)}>
              {goals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && <div className="nexus-library-error">{error}</div>}
        <div className="nexus-library-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!canConfirm}>
            {saving
              ? 'Creating goal…'
              : mode === 'new'
                ? 'Create goal and plan'
                : 'Plan this goal'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  )
}
