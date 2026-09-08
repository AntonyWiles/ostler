import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import { HarnessTask } from '@shared/nexus-api'
import { ModalBackdrop } from '../../components/ModalBackdrop'

interface AgentReportModalProps {
  task: HarnessTask
  onClose: () => void
}

/**
 * Shows the completion report for a finished task, including Nexus-observed
 * tool and file evidence for embedded sessions.
 */
export function AgentReportModal({ task, onClose }: AgentReportModalProps) {
  const report = task.report
  if (!report) return null

  return (
    <ModalBackdrop className="nexus-project-detail-modal-backdrop" onClose={onClose}>
      <section
        className="nexus-project-detail-modal nexus-agent-report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-report-title"
      >
        <header className="nexus-harness-automation-header">
          <div>
            <span className="nexus-project-task-kicker">
              {report.missing
                ? 'EMBEDDED COMPLETION REPORT MISSING — REVIEW REQUIRED'
                : task.report?.toolsRun
                  ? 'EMBEDDED AGENT COMPLETION REPORT'
                  : "AGENT'S OWN REPORT — NOT WRITTEN BY NEXUS"}
            </span>
            <h2 id="agent-report-title" className="overlay-ellipsis">
              {task.title}
            </h2>
          </div>
        </header>

        <p className="nexus-improvement-review-meta">
          Submitted {formatDistanceToNow(new Date(report.submittedAt))} ago by the agent that
          completed this task.
        </p>

        <p
          className={
            report.missing
              ? 'nexus-project-tasks-error nexus-harness-report-summary'
              : 'nexus-harness-report-summary'
          }
        >
          {report.summary}
        </p>

        {report.toolsRun && (
          <>
            <h3>Tools run</h3>
            {report.toolsRun.length ? (
              <ul className="nexus-project-detail-diff-file-list">
                {report.toolsRun.map((tool) => (
                  <li key={tool}>
                    <code>{tool}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="nexus-project-detail-empty">No intercepted tool calls were recorded.</p>
            )}
          </>
        )}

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
          <p className="nexus-project-detail-empty">No changed files were detected.</p>
        )}

        <div className="nexus-project-detail-modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    </ModalBackdrop>
  )
}
