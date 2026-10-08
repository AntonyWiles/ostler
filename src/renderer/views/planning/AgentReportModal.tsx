import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import { HarnessTask } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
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
                ? 'Built-in agent sent no report: review needed'
                : report.inconsistent
                  ? "The agent's report doesn't match its changes: review needed"
                  : task.report?.toolsRun
                    ? 'Built-in agent report'
                    : `The agent's own report, not written by ${BRAND.name}`}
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

        {report.inconsistent && (
          <p className="nexus-project-tasks-error" role="alert">
            {report.inconsistentReason ??
              `This report doesn't match what ${BRAND.name} saw in the agent workspace.`}
          </p>
        )}

        <p
          className={
            report.missing || report.inconsistent
              ? 'nexus-project-tasks-error nexus-harness-report-summary'
              : 'nexus-harness-report-summary'
          }
        >
          {report.summary}
        </p>

        {report.filesChangedSource === 'nexus' && (
          <p className="nexus-project-detail-empty">
            The agent named no files. {BRAND.name} rebuilt this list from the agent workspace&apos;s
            changes, so it shows what changed, not the agent&apos;s account of what it did.
          </p>
        )}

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
