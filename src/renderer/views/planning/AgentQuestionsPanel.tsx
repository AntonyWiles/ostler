import { useState } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Badge, Button, Card, InlineAlert, TextField } from '../../ui'

/**
 * Pending agent questions, answerable in place. These used to live only in the
 * project Agents tab, so Planning could report that an agent was waiting but
 * not let you unblock it without navigating away.
 */
export function AgentQuestionsPanel({ ws }: { ws: PlanningWorkspace }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const questions = ws.pendingQuestions
  if (questions.length === 0) return null

  const answer = async (questionId: string) => {
    const text = (drafts[questionId] || '').trim()
    if (!text) return
    setBusyId(questionId)
    setError(null)
    const result = await window.nexusAPI.answerHarnessQuestion(ws.projectId, questionId, text)
    if (result.ok) {
      setDrafts((prev) => ({ ...prev, [questionId]: '' }))
      await ws.loadPlanning()
    } else {
      setError(result.error)
    }
    setBusyId(null)
  }

  return (
    <Card as="section" aria-label="Agent questions" className="overview-panel">
      <h3 className="overview-panel__title">
        Agent questions <Badge>{questions.length}</Badge>
      </h3>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      <ul className="overview-panel__list">
        {questions.map((question) => (
          <li key={question.id} className="overview-question">
            <p>
              <strong>{question.sessionTitle}</strong> asked: {question.question}
            </p>
            <form
              className="overview-question__form"
              onSubmit={(event) => {
                event.preventDefault()
                void answer(question.id)
              }}
            >
              <TextField
                label={`Answer for ${question.sessionTitle}`}
                hideLabel
                className="overview-question__field"
                value={drafts[question.id] || ''}
                onChange={(event) =>
                  setDrafts((prev) => ({ ...prev, [question.id]: event.target.value }))
                }
                placeholder="Your answer"
              />
              <Button
                type="submit"
                variant="primary"
                loading={busyId === question.id}
                disabled={!(drafts[question.id] || '').trim()}
                disabledReason="Write an answer first"
              >
                Answer
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </Card>
  )
}
