import { useState } from 'react'
import type { HarnessTaskRejection } from '@shared/nexus-api'

const DISPOSITIONS: [HarnessTaskRejection['disposition'], string, string][] = [
  [
    'retry',
    'Back in the queue',
    'Another agent picks it up, carrying your reason in the task details.'
  ],
  [
    'rework',
    'Back to planning',
    'Cancels the queue entry so you can revise the work item before queuing it again.'
  ],
  ['hold', 'Hold it', 'Stays queued but held — it shows as Blocked and no agent will take it.']
]

/**
 * Rejecting an agent's work, wherever review happens.
 *
 * Review used to have two exits and neither carried a verdict: accept took the
 * work, discard threw the branch away silently and the task went back to the
 * queue with no record of what was wrong -- so the next agent repeated it. This
 * asks for the two things only a human can supply: why, and what should happen
 * to the task now. Nexus routes it accordingly and never decides that itself.
 */
export function RejectWorkForm({
  busy,
  onReject
}: {
  busy: boolean
  onReject: (reason: string, disposition: HarnessTaskRejection['disposition']) => void
}) {
  const [reason, setReason] = useState('')
  const [disposition, setDisposition] = useState<HarnessTaskRejection['disposition']>('retry')

  return (
    <div className="nexus-harness-reject-form">
      <label>
        <span>Why is this being rejected?</span>
        <textarea
          rows={3}
          value={reason}
          autoFocus
          placeholder="What is wrong with the work, specifically. The next agent to pick this up is handed exactly this text."
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <fieldset>
        <legend>Then what happens to the task?</legend>
        {DISPOSITIONS.map(([value, label, hint]) => (
          <label key={value} title={hint}>
            <input
              type="radio"
              name="reject-disposition"
              checked={disposition === value}
              onChange={() => setDisposition(value)}
            />
            <span>
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="nexus-harness-reject-actions">
        <button
          type="button"
          className="nexus-harness-small-button nexus-harness-danger"
          disabled={busy || reason.trim().length === 0}
          title={
            reason.trim().length === 0
              ? 'A reason is required: it is the whole point of rejecting rather than discarding.'
              : 'Discards this workspace, records the reason on the task, and routes it as chosen.'
          }
          onClick={() => onReject(reason, disposition)}
        >
          Reject and discard the workspace
        </button>
      </div>
    </div>
  )
}
