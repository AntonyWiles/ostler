import React, { useState } from 'react'
import { PlanningWorkItem } from '@shared/nexus-api'

interface TaskRatingReflectionModalProps {
  task: PlanningWorkItem
  onSave: (note: string) => void
  onSkip: () => void
}

export function TaskRatingReflectionModal({
  task,
  onSave,
  onSkip
}: TaskRatingReflectionModalProps) {
  const [why, setWhy] = useState('')
  const [improve, setImprove] = useState('')

  const save = () => {
    const parts: string[] = []
    if (why.trim()) parts.push(`Why ${task.rating} star${task.rating === 1 ? '' : 's'}: ${why.trim()}`)
    if (improve.trim()) parts.push(`What would have improved this: ${improve.trim()}`)
    onSave(parts.join('\n'))
  }

  return (
    <div className="nexus-project-task-editor-backdrop" role="presentation">
      <section
        className="nexus-rating-reflection-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rating-reflection-title"
      >
        <header>
          <div>
            <span className="nexus-project-task-kicker">TASK REFLECTION</span>
            <h2 id="rating-reflection-title">
              {'★'.repeat(task.rating)}
              {'☆'.repeat(5 - task.rating)} — {task.title}
            </h2>
          </div>
        </header>
        <p className="nexus-settings-help-text">
          A quick note for future-you. Both fields are optional — skip if you just want the star.
        </p>
        <div className="nexus-settings-form-group">
          <label htmlFor="rating-why">Why {task.rating} star{task.rating === 1 ? '' : 's'}?</label>
          <textarea
            id="rating-why"
            rows={2}
            value={why}
            onChange={(event) => setWhy(event.target.value)}
            placeholder="What's still nagging at you about this task?"
          />
        </div>
        <div className="nexus-settings-form-group">
          <label htmlFor="rating-improve">What would have improved this task?</label>
          <textarea
            id="rating-improve"
            rows={2}
            value={improve}
            onChange={(event) => setImprove(event.target.value)}
            placeholder="What would take this from where it is to a 5?"
          />
        </div>
        <footer>
          <button type="button" onClick={onSkip}>
            Skip
          </button>
          <button type="button" className="nexus-project-detail-btn-primary" onClick={save}>
            Save note
          </button>
        </footer>
      </section>
    </div>
  )
}
