import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import { HarnessTask } from '@shared/nexus-api'

interface AgentReportModalProps {
  task: HarnessTask
  onClose: () => void
}

/**
 * Shows the completion report an agent submitted for a finished task —
 * files it says it changed plus its own short summary. Always labeled as
 * agent-authored content, distinct from anything Nexus itself generates.
 */
export function AgentReportModal({ task, onClose }: AgentReportModalProps) {
  const report = task.report
  if (!report) return null

  return (
    <div className="nexus-project-detail-modal-backdrop" role="presentation">
      <section
        className="nexus-project-detail-modal nexus-agent-report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-report-title"
      >
        <header className="nexus-harness-automation-header">
          <div>
            <span className="nexus-project-task-kicker">AGENT'S OWN REPORT — NOT WRITTEN BY NEXUS</span>
            <h2 id="agent-report-title" className="overlay-ellipsis">
              {task.title}
            </h2>
          </div>
        </header>

        <p className="nexus-improvement-review-meta">
          Submitted {formatDistanceToNow(new Date(report.submittedAt))} ago by the agent that completed
          this task.
        </p>

        <p className="nexus-harness-report-summary">{report.summary}</p>

        <h3>Files changed</h3>
        {report.filesChanged.length > 0 ? (
          <ul className="nexus-project-detail-diff-file-list">
            {report.filesChanged.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p className="nexus-project-detail-empty">The agent did not list any changed files.</p>
        )}

        <div className="nexus-project-detail-modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    </div>
  )
}
