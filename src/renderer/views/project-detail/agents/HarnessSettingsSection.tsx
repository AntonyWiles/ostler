import React, { useState, useEffect } from 'react'
import { formatDistanceToNow } from 'date-fns'
import {
  HarnessProjectState,
  HarnessReport,
  normalizeHarnessCommitRules,
  WatchedProject
} from '@shared/nexus-api'
import { buildHarnessBaseUrl, isHarnessPort } from '../../../lib/harness-url'

interface HarnessSettingsSectionProps {
  id: string
  project: WatchedProject
  setProject: React.Dispatch<React.SetStateAction<WatchedProject | null>>
  refreshProjects: () => void
  harnessState: HarnessProjectState
  harnessReport: HarnessReport | null
  harnessPort: number | null
  harnessBusy: boolean
  setHarnessBusy: (busy: boolean) => void
  setHarnessError: (err: string | null) => void
  runHarnessAction: (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>
}

export function HarnessSettingsSection({
  id,
  project,
  setProject,
  refreshProjects,
  harnessState,
  harnessReport,
  harnessPort,
  harnessBusy,
  setHarnessBusy,
  setHarnessError,
  runHarnessAction
}: HarnessSettingsSectionProps) {
  const [snapshotPath, setSnapshotPath] = useState('')
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  const [tokenCopied, setTokenCopied] = useState(false)
  const [commitRulesDraft, setCommitRulesDraft] = useState('[]')
  const [commitRulesDirty, setCommitRulesDirty] = useState(false)
  const [automationCopied, setAutomationCopied] = useState(false)

  useEffect(() => {
    if (!project || commitRulesDirty) return
    setCommitRulesDraft(JSON.stringify(project.harnessCommitRules ?? [], null, 2))
  }, [project, commitRulesDirty])

  return (
    <>
      <details className="nexus-project-detail-agent-section">
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>Agent commit gate</h3>
        </summary>
        <p className="nexus-project-detail-harness-help" style={{ margin: '10px 0' }}>
          These rules run as a pre-commit hook only inside Nexus agent workspaces. A rejected commit
          tells the agent which rule failed and what to fix. Changes take effect for active sessions
          on their next commit.
        </p>
        <textarea
          className="nexus-harness-commit-rules"
          rows={14}
          value={commitRulesDraft}
          spellCheck={false}
          aria-label="Agent commit rules JSON"
          onChange={(event) => {
            setCommitRulesDraft(event.target.value)
            setCommitRulesDirty(true)
          }}
        />
        <p className="nexus-project-detail-harness-help">
          Supported kinds: <code>forbid-path</code>, <code>require-path</code>,{' '}
          <code>forbid-content</code>, <code>require-content</code>. Path patterns are globs;
          content patterns are regular expressions. Example:{' '}
          <code>{`[{"id":"no-env","kind":"forbid-path","pathPattern":"*.env","errorMessage":"Do not commit environment files."}]`}</code>
        </p>
        <button
          type="button"
          disabled={harnessBusy || !commitRulesDirty}
          onClick={async () => {
            if (!project) return
            try {
              const rules = normalizeHarnessCommitRules(JSON.parse(commitRulesDraft))
              setHarnessBusy(true)
              setHarnessError(null)
              const result = await window.nexusAPI.updateProject(project.id, {
                harnessCommitRules: rules
              })
              if (!result.ok) {
                setHarnessError(result.error)
                return
              }
              setProject(result.value)
              setCommitRulesDraft(JSON.stringify(result.value.harnessCommitRules ?? [], null, 2))
              setCommitRulesDirty(false)
              refreshProjects()
            } catch (error) {
              setHarnessError(
                error instanceof Error ? error.message : 'Commit rules must be valid JSON.'
              )
            } finally {
              setHarnessBusy(false)
            }
          }}
        >
          Save commit rules
        </button>
      </details>

      <details className="nexus-project-detail-agent-section">
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>Planning automation API</h3>
        </summary>
        <p className="nexus-project-detail-harness-help">
          Generate this broader loopback credential only when you explicitly choose to enable
          conversational planning automation.
        </p>
        {project.automationToken ? (
          <div className="nexus-harness-connect">
            <code className="nexus-harness-token">{project.automationToken}</code>
            <button
              type="button"
              disabled={harnessBusy}
              onClick={async () => {
                const r = await window.nexusAPI.copyText(
                  `Authorization: Bearer ${project.automationToken}`
                )
                if (!r.ok) setHarnessError(r.error)
                else {
                  setAutomationCopied(true)
                  setTimeout(() => setAutomationCopied(false), 2000)
                }
              }}
            >
              {automationCopied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              disabled={harnessBusy}
              onClick={async () => {
                if (!confirm('Regenerate this automation token?')) return
                const r = await window.nexusAPI.generateAutomationToken(id)
                if (r.ok) {
                  setProject(r.value)
                  refreshProjects()
                } else setHarnessError(r.error)
              }}
            >
              Regenerate token
            </button>
            <button
              type="button"
              disabled={harnessBusy}
              onClick={async () => {
                if (!confirm('Revoke this automation token?')) return
                const r = await window.nexusAPI.revokeAutomationToken(id)
                if (r.ok) {
                  setProject(r.value)
                  refreshProjects()
                } else setHarnessError(r.error)
              }}
            >
              Revoke
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={harnessBusy}
            onClick={async () => {
              if (!confirm('Generate an automation token?')) return
              const r = await window.nexusAPI.generateAutomationToken(id)
              if (r.ok) {
                setProject(r.value)
                refreshProjects()
              } else setHarnessError(r.error)
            }}
          >
            Generate automation token
          </button>
        )}
      </details>

      <details className="nexus-project-detail-agent-section">
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>Connect manually (advanced)</h3>
        </summary>
        <p className="nexus-project-detail-harness-help" style={{ margin: '10px 0' }}>
          For an agent that isn't started from Nexus — it self-registers by calling{' '}
          <code>POST /session/start</code> with this shared project token, instead of Nexus creating
          its session for it. This token is separate from every "New agent session" session's own
          token above, so regenerating it only affects agents connected this way — it never
          disconnects a sandboxed session.
        </p>
        <div className="nexus-harness-connect">
          <code>
            http://127.0.0.1:{harnessPort ?? '…'}/harness/{project.id}
          </code>
          <code className="nexus-harness-token">{project.harnessToken}</code>
          <button
            type="button"
            disabled={!isHarnessPort(harnessPort)}
            onClick={async () => {
              if (!isHarnessPort(harnessPort)) return
              const copied = await window.nexusAPI.copyText(
                `Base URL: ${buildHarnessBaseUrl(harnessPort, project.id)}\nAuthorization: Bearer ${project.harnessToken}\n\nFirst call GET /help (with the Authorization header) to see the available routes and how to use them.`
              )
              if (!copied.ok) {
                setHarnessError(copied.error)
                return
              }
              setTokenCopied(true)
              setTimeout(() => setTokenCopied(false), 2000)
            }}
          >
            {tokenCopied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            disabled={harnessBusy}
            onClick={async () => {
              if (
                !confirm(
                  'Regenerate this shared token? Any agent connected via "Connect manually" will need the new one. Sessions started with "New agent session" are unaffected — they use their own tokens.'
                )
              )
                return
              setHarnessBusy(true)
              setHarnessError(null)
              const result = await window.nexusAPI.regenerateHarnessToken(id)
              if (result.ok) {
                setProject(result.value)
                refreshProjects()
              } else {
                setHarnessError(result.error)
              }
              setHarnessBusy(false)
            }}
          >
            Regenerate token
          </button>
        </div>
      </details>

      {harnessState.questions.some((q) => q.status === 'pending') && (
        <div className="nexus-harness-questions">
          <h3>Agent questions awaiting an answer</h3>
          {harnessState.questions
            .filter((q) => q.status === 'pending')
            .map((q) => (
              <div key={q.id} className="nexus-harness-question">
                <div className="nexus-harness-question-text">
                  <strong>{q.sessionTitle}</strong> asked: {q.question}
                </div>
                <div className="nexus-harness-form">
                  <input
                    value={answerDrafts[q.id] || ''}
                    onChange={(event) =>
                      setAnswerDrafts((prev) => ({ ...prev, [q.id]: event.target.value }))
                    }
                    placeholder="Your answer"
                    aria-label={`Answer for ${q.sessionTitle}`}
                  />
                  <button
                    type="button"
                    disabled={harnessBusy || !(answerDrafts[q.id] || '').trim()}
                    onClick={async () => {
                      const ok = await runHarnessAction(() =>
                        window.nexusAPI.answerHarnessQuestion(id, q.id, answerDrafts[q.id])
                      )
                      if (ok) setAnswerDrafts((prev) => ({ ...prev, [q.id]: '' }))
                    }}
                  >
                    Answer
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      <details className="nexus-harness-automation nexus-harness-disclosure">
        <summary>
          <span>Reporting &amp; health</span>
          <span
            className={`nexus-harness-report-status ${harnessReport?.healthStatus || 'unknown'}`}
          >
            {harnessReport?.healthStatus || 'unknown'}
          </span>
        </summary>
        <div className="nexus-harness-disclosure-content">
          <div className="nexus-harness-automation-header">
            <div>
              <h3>Automated reporting</h3>
              <p>
                {harnessState.automation?.running
                  ? `Reports refresh every ${Math.round((harnessState.automation.reportIntervalMs || 60000) / 1000)}s.`
                  : 'Reporting will start when harness monitoring is enabled.'}
              </p>
            </div>
            <span
              className={`nexus-harness-report-status ${harnessReport?.healthStatus || 'unknown'}`}
            >
              {harnessReport?.healthStatus || 'unknown'}
            </span>
          </div>
          {harnessReport ? (
            <>
              <p className="nexus-harness-report-summary">{harnessReport.summary}</p>
              <div className="nexus-harness-report-metrics">
                <span>
                  <strong>{harnessReport.metrics.activeSessions}</strong> active
                </span>
                <span>
                  <strong>{harnessReport.metrics.reviewSessions}</strong> review
                </span>
                <span>
                  <strong>
                    {harnessReport.metrics.usedWorkspaceSlots}/
                    {harnessReport.metrics.maximumWorkspaceSlots}
                  </strong>{' '}
                  workspaces
                </span>
                <span>
                  <strong>{harnessReport.metrics.pendingTasks}</strong> pending
                </span>
                <span>
                  <strong>{harnessReport.metrics.lockedFiles}</strong> locked
                </span>
                <span>
                  <strong>{harnessReport.metrics.recentEvents}</strong> events / 24h
                </span>
              </div>
              {harnessReport.alerts.length > 0 && (
                <ul className="nexus-harness-report-alerts">
                  {harnessReport.alerts.map((alert) => (
                    <li key={alert.code} className={alert.severity}>
                      <strong>{alert.title}</strong>
                      <span>{alert.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="nexus-harness-report-actions">
                <span>Updated {formatDistanceToNow(new Date(harnessReport.generatedAt))} ago</span>
                <button
                  type="button"
                  disabled={harnessBusy}
                  onClick={() => runHarnessAction(() => window.nexusAPI.getHarnessReport(id))}
                >
                  Refresh report
                </button>
                <button
                  type="button"
                  disabled={harnessBusy}
                  onClick={async () => {
                    setHarnessBusy(true)
                    setHarnessError(null)
                    const result = await window.nexusAPI.exportHarnessReport(id, 'markdown')
                    if (!result.ok) setHarnessError(result.error)
                    setHarnessBusy(false)
                  }}
                >
                  Export Markdown
                </button>
                <button
                  type="button"
                  disabled={harnessBusy}
                  onClick={async () => {
                    setHarnessBusy(true)
                    setHarnessError(null)
                    const result = await window.nexusAPI.exportHarnessReport(id, 'json')
                    if (!result.ok) setHarnessError(result.error)
                    setHarnessBusy(false)
                  }}
                >
                  Export JSON
                </button>
              </div>
            </>
          ) : (
            <p className="nexus-project-detail-empty">Waiting for the first report...</p>
          )}
        </div>
      </details>

      <div className="nexus-project-detail-agent-section">
        <h3>File Presence</h3>
        {harnessState.filePresence.length > 0 ? (
          <ul className="nexus-project-detail-file-list">
            {harnessState.filePresence.map((f) => (
              <li key={f.path}>
                <span className="nexus-project-detail-file-path">{f.path}</span>
                <span className={`nexus-project-detail-file-type ${f.type}`}>{f.type}</span>
                <button
                  type="button"
                  disabled={harnessBusy}
                  className="nexus-harness-small-button nexus-harness-danger"
                  onClick={() => {
                    if (!confirm(`Force-clear ${f.path}? Use this only if it's stuck.`)) return
                    runHarnessAction(() => window.nexusAPI.forceClearHarnessFile(id, f.path))
                  }}
                >
                  Force clear
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="nexus-project-detail-empty">No locked or checked out files.</p>
        )}
      </div>

      <div className="nexus-project-detail-agent-section">
        <h3>Snapshots & Recovery</h3>
        <div className="nexus-harness-form">
          <input
            value={snapshotPath}
            onChange={(event) => setSnapshotPath(event.target.value)}
            placeholder="Relative file path to snapshot"
            aria-label="Snapshot file path"
          />
          <button
            type="button"
            disabled={harnessBusy}
            onClick={() =>
              runHarnessAction(() => window.nexusAPI.createHarnessSnapshot(id, snapshotPath))
            }
          >
            Create snapshot
          </button>
        </div>
        {harnessState.snapshots.length > 0 ? (
          <ul className="nexus-harness-snapshot-list">
            {harnessState.snapshots.map((snapshot) => (
              <li key={snapshot.id}>
                <span>{snapshot.relativePath}</span>
                <span>{snapshot.sizeBytes} bytes</span>
                <button
                  type="button"
                  disabled={harnessBusy}
                  onClick={() => {
                    if (
                      confirm(
                        `Create a recovery copy of ${snapshot.relativePath} in Nexus data? The watched project will not be changed.`
                      )
                    ) {
                      runHarnessAction(() =>
                        window.nexusAPI.restoreHarnessSnapshot(id, snapshot.id, true)
                      )
                    }
                  }}
                >
                  Export recovery copy
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="nexus-project-detail-empty">No snapshots created.</p>
        )}
        {harnessState.recoveryRecords.length > 0 && (
          <p className="nexus-harness-recovery-note">
            Last recovery export: {harnessState.recoveryRecords.at(-1)?.relativePath}
          </p>
        )}
      </div>
    </>
  )
}
