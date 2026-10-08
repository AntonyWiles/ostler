import { useState } from 'react'
import type { HarnessTaskRejection } from '@shared/nexus-api'
import { Button, Radio, RadioGroup, TextArea } from '../../ui'
import './RejectWorkForm.css'

const DISPOSITIONS: [HarnessTaskRejection['disposition'], string, string][] = [
  [
    'retry',
    'Back in the queue',
    'Another agent picks it up, carrying your reason in the task details.'
  ],
  [
    'rework',
    'Back to planning',
    'Cancels the agent run so you can revise the task before you queue it again.'
  ],
  ['hold', 'Hold it', 'Stays queued but on hold: it shows as Blocked and no agent takes it.']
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

  const missing = reason.trim().length === 0
  return (
    <div className="reject-work-form">
      <TextArea
        label="Why is this being rejected?"
        hint="Say what is wrong with the work. The next agent to pick this up is given exactly this text."
        rows={3}
        autoFocus
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <RadioGroup legend="Then what happens to the task?">
        {DISPOSITIONS.map(([value, label, hint]) => (
          <Radio
            key={value}
            name="reject-disposition"
            label={label}
            hint={hint}
            checked={disposition === value}
            onChange={() => setDisposition(value)}
          />
        ))}
      </RadioGroup>
      <div className="reject-work-form__actions">
        <Button
          size="sm"
          variant="danger"
          disabled={busy || missing}
          disabledReason={
            missing
              ? 'A reason is required: it is the whole point of rejecting rather than discarding.'
              : undefined
          }
          title="Discards the changes, records your reason on the task, and does what you chose."
          onClick={() => onReject(reason, disposition)}
        >
          Reject and discard changes
        </Button>
      </div>
    </div>
  )
}
