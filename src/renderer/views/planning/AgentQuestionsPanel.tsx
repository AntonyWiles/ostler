import { useState } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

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
    <article className="nexus-planning-focus nexus-planning-questions" aria-label="Agent questions">
      <header>
        <div>
          <span className="nexus-planning-eyebrow">Agent waiting</span>
          <h2>Questions</h2>
        </div>
        <strong>{questions.length}</strong>
      </header>

      {error && (
        <p className="nexus-planning-error" role="alert">
          {error}
        </p>
      )}

      <div className="nexus-planning-questions-list">
        {questions.map((question) => (
          <div key={question.id} className="nexus-planning-question">
            <p className="nexus-planning-question-text">
              <strong>{question.sessionTitle}</strong> asked: {question.question}
            </p>
            <div className="nexus-planning-question-form">
              <input
                value={drafts[question.id] || ''}
                onChange={(event) =>
                  setDrafts((prev) => ({ ...prev, [question.id]: event.target.value }))
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void answer(question.id)
                }}
                placeholder="Your answer"
                aria-label={`Answer for ${question.sessionTitle}`}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyId === question.id || !(drafts[question.id] || '').trim()}
                onClick={() => void answer(question.id)}
              >
                {busyId === question.id ? 'Sending…' : 'Answer'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </article>
  )
}
