import { useState } from 'react'
import type { HarnessTaskRejection } from '@shared/nexus-api'
import { Button, Radio, RadioGroup, TextArea } from '../../ui'
import './RejectWorkForm.css'
import { t } from '@shared/i18n'

/** Where rejected work goes; the words are `agents:rejectWorkForm.<value>.label` and `.hint`. */
const DISPOSITIONS: HarnessTaskRejection['disposition'][] = ['retry', 'rework', 'hold']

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
        label={t('agents:rejectWorkForm.whyBeingRejected')}
        hint={t('agents:rejectWorkForm.sayWhatWrongWork')}
        rows={3}
        autoFocus
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <RadioGroup legend={t('agents:rejectWorkForm.thenWhatHappensTask')}>
        {DISPOSITIONS.map((value) => (
          <Radio
            key={value}
            name="reject-disposition"
            label={t(`agents:rejectWorkForm.disposition.${value}.label`)}
            hint={t(`agents:rejectWorkForm.disposition.${value}.hint`)}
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
          disabledReason={missing ? t('agents:rejectWorkForm.reasonRequiredWholePoint') : undefined}
          title={t('agents:rejectWorkForm.discardsChangesRecordsReason')}
          onClick={() => onReject(reason, disposition)}
        >
          {t('agents:rejectWorkForm.rejectDiscardChanges')}
        </Button>
      </div>
    </div>
  )
}
