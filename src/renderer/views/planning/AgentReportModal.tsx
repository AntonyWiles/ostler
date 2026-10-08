import { formatDistanceToNow } from 'date-fns'
import { HarnessTask } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { Button, Dialog, InlineAlert } from '../../ui'
import './planning-dialogs.css'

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

  const source = report.missing
    ? 'The built-in agent sent no report, so this needs your review.'
    : report.inconsistent
      ? "The agent's report doesn't match its changes, so this needs your review."
      : report.toolsRun
        ? 'Report from the built-in agent.'
        : `The agent's own report, not written by ${BRAND.name}.`

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={task.title}
      description={source}
      footer={
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="dialog-form">
        <p className="dialog-muted">
          Sent {formatDistanceToNow(new Date(report.submittedAt), { addSuffix: true })} by the agent
          that finished this task.
        </p>

        {report.inconsistent && (
          <InlineAlert tone="danger">
            {report.inconsistentReason ??
              `This report doesn't match what ${BRAND.name} saw in the agent workspace.`}
          </InlineAlert>
        )}

        {report.missing ? (
          <InlineAlert tone="warning">{report.summary}</InlineAlert>
        ) : (
          <p className="dialog-report">{report.summary}</p>
        )}

        {report.filesChangedSource === 'nexus' && (
          <InlineAlert tone="info">
            The agent named no files. {BRAND.name} rebuilt this list from the agent
            workspace&apos;s changes, so it shows what changed, not the agent&apos;s account of
            what it did.
          </InlineAlert>
        )}

        {report.toolsRun && (
          <section className="dialog-section">
            <h3 className="dialog-section__title">Tools run</h3>
            {report.toolsRun.length ? (
              <ul className="dialog-list dialog-list--code">
                {report.toolsRun.map((tool) => (
                  <li key={tool}>
                    <code>{tool}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dialog-muted">No tool calls were recorded.</p>
            )}
          </section>
        )}

        <section className="dialog-section">
          <h3 className="dialog-section__title">Files changed</h3>
          {report.filesChanged.length > 0 ? (
            <ul className="dialog-list dialog-list--code">
              {report.filesChanged.map((path) => (
                <li key={path}>
                  <code>{path}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dialog-muted">No changed files were found.</p>
          )}
        </section>
      </div>
    </Dialog>
  )
}
