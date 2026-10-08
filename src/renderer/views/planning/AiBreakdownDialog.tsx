import { useEffect, useState } from 'react'
import { plural } from '@shared/plural'
import type { PlanningPriority } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { ProposedAttachments } from '../../components/ProposedAttachments'
import { AiByline, AiWarnings } from '../../components/AiByline'
import { Button, Checkbox, Dialog, InlineAlert, Select, TextArea, TextField } from '../../ui'
import './planning-dialogs.css'
import { t } from '@shared/i18n'

const PRIORITY_OPTIONS = TASK_PRIORITIES.map((priority) => ({
  value: priority,
  label: taskPriorityLabel(priority)
}))

/** Review Nexus AI's breakdown of a goal; only the ticked suggestions become backlog tasks. */
export function AiBreakdownDialog({ ws }: { ws: PlanningWorkspace }) {
  // Per suggestion index, the proposed attachments the human left ticked.
  const [attachments, setAttachments] = useState<Record<number, string[]>>({})
  const draftKey = ws.aiDraft?.generatedAt
  useEffect(() => setAttachments({}), [draftKey])
  if (!ws.aiDraft) return null
  const aiDraft = ws.aiDraft
  const count = ws.selectedSuggestions.length

  return (
    <Dialog
      open
      size="lg"
      onClose={ws.closeAiDraft}
      canDismiss={!ws.busy}
      closeOnBackdrop={false}
      title={t('ai:aiBreakdownDialog.breakDown', { aiGoalTitle: ws.aiGoalTitle })}
      description={t('ai:aiBreakdownDialog.onlyTasksTickAdded')}
      footer={
        <>
          <Button onClick={ws.closeAiDraft} disabled={ws.busy}>
            {t('ai:aiBreakdownDialog.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={ws.busy}
            disabled={count === 0}
            disabledReason={t('ai:aiBreakdownDialog.tickLeastOneTask')}
            onClick={() => void ws.addAiSuggestions(attachments)}
          >
            {t('ai:aiBreakdownDialog.addTasks', { count })}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <AiByline model={aiDraft.model} at={aiDraft.generatedAt} />
        {ws.error && <InlineAlert tone="danger">{ws.error}</InlineAlert>}
        {aiDraft.summary && <p>{aiDraft.summary}</p>}
        <AiWarnings warnings={aiDraft.warnings} assumptions={aiDraft.assumptions} />
        {aiDraft.suggestions.length === 0 ? (
          <p className="dialog-muted">{t('ai:aiBreakdownDialog.nexusAiDidNot')}</p>
        ) : (
          <ol className="suggestion__list">
            {aiDraft.suggestions.map((suggestion, index) => {
              const included = ws.selectedSuggestions.includes(index)
              return (
                <li key={`${index}`} className={`suggestion${included ? '' : ' is-excluded'}`}>
                  <div className="suggestion__head">
                    <Checkbox
                      label={t('ai:aiBreakdownDialog.addSuggestion', { number: index + 1 })}
                      checked={included}
                      disabled={ws.busy}
                      onChange={(event) =>
                        ws.setSelectedSuggestions((current) =>
                          event.target.checked
                            ? [...current, index]
                            : current.filter((value) => value !== index)
                        )
                      }
                    />
                  </div>
                  <div className="dialog-form__row">
                    <TextField
                      label={t('ai:aiBreakdownDialog.suggestionTitle', { number: index + 1 })}
                      value={suggestion.title}
                      disabled={ws.busy}
                      onChange={(event) =>
                        ws.updateAiSuggestion(index, { title: event.target.value })
                      }
                    />
                    <Select
                      label={t('ai:aiBreakdownDialog.suggestionPriority', { number: index + 1 })}
                      value={suggestion.priority}
                      disabled={ws.busy}
                      options={PRIORITY_OPTIONS}
                      onChange={(event) =>
                        ws.updateAiSuggestion(index, {
                          priority: event.target.value as PlanningPriority
                        })
                      }
                    />
                  </div>
                  <TextArea
                    label={t('ai:aiBreakdownDialog.suggestionDescription', { number: index + 1 })}
                    value={suggestion.description}
                    disabled={ws.busy}
                    rows={3}
                    onChange={(event) =>
                      ws.updateAiSuggestion(index, { description: event.target.value })
                    }
                  />
                  <TextArea
                    label={t('ai:aiBreakdownDialog.suggestionChecklist', { number: index + 1 })}
                    hint={t('ai:aiBreakdownDialog.oneThingCheckPer')}
                    value={suggestion.acceptanceCriteria.join('\n')}
                    disabled={ws.busy}
                    rows={2}
                    onChange={(event) =>
                      ws.updateAiSuggestion(index, {
                        acceptanceCriteria: event.target.value.split('\n')
                      })
                    }
                  />
                  {suggestion.rationale && <p className="dialog-muted">{suggestion.rationale}</p>}
                  {suggestion.evidence.length > 0 && (
                    <p className="dialog-muted">
                      {t('ai:aiBreakdownDialog.evidence', {
                        join: suggestion.evidence.join(' · ')
                      })}
                    </p>
                  )}
                  <ProposedAttachments
                    projectId={aiDraft.projectId}
                    proposed={suggestion.attachments}
                    selected={attachments[index] ?? suggestion.attachments ?? []}
                    disabled={ws.busy}
                    onChange={(ids) => setAttachments((current) => ({ ...current, [index]: ids }))}
                  />
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </Dialog>
  )
}
