import React, { useState, useEffect } from 'react'
import { formatDistanceToNow } from 'date-fns'
import {
  HarnessProjectState,
  HarnessReport,
  normalizeHarnessCommitRules,
  WatchedProject
} from '@shared/nexus-api'
import { buildAutomationBaseUrl, buildHarnessBaseUrl, isHarnessPort } from '../../lib/harness-url'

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
  const [tokenCopied, setTokenCopied] = useState(false)
  const [commitRulesDraft, setCommitRulesDraft] = useState('[]')
  const [commitRulesDirty, setCommitRulesDirty] = useState(false)
  const [automationCopied, setAutomationCopied] = useState(false)
  const [automationPort, setAutomationPort] = useState<number | null>(null)

  const [autoDispatchEnabled, setAutoDispatchEnabled] = useState(false)
  const [autoDispatchConcurrency, setAutoDispatchConcurrency] = useState(1)
  const [autoDispatchAiOverrideEnabled, setAutoDispatchAiOverrideEnabled] = useState(false)
  const [autoQueueReadyWork, setAutoQueueReadyWork] = useState(false)
  const [autoAcceptNoChangeSessions, setAutoAcceptNoChangeSessions] = useState(false)
  const [autoArchiveDays, setAutoArchiveDays] = useState(0)
  const [autoDispatchProvider, setAutoDispatchProvider] = useState('openai')
  const [autoDispatchModel, setAutoDispatchModel] = useState('gpt-4o')
  const [autoDispatchSaving, setAutoDispatchSaving] = useState(false)
  const [autoDispatchNotice, setAutoDispatchNotice] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getConfig().then((res) => {
      if (res.ok) setAutomationPort(res.value.automationApi.port)
    })
  }, [])

  useEffect(() => {
    if (!id) return
    void window.nexusAPI.getProjectAutoDispatchConfig(id).then((res) => {
      if (res.ok) {
        setAutoDispatchEnabled(res.value.enabled)
        setAutoDispatchConcurrency(Math.max(1, res.value.maxConcurrentEmbeddedSessions || 1))
        setAutoDispatchAiOverrideEnabled(res.value.aiOverrideEnabled)
        setAutoQueueReadyWork(res.value.autoQueueReadyWork)
        setAutoAcceptNoChangeSessions(res.value.autoAcceptNoChangeSessions)
        setAutoArchiveDays(res.value.autoArchiveDoneAfterDays ?? 0)
        setAutoDispatchProvider(res.value.defaultProvider || 'openai')
        setAutoDispatchModel(res.value.defaultModel || 'gpt-4o')
      }
    })
  }, [id])

  useEffect(() => {
    if (!project || commitRulesDirty) return
    setCommitRulesDraft(JSON.stringify(project.harnessCommitRules ?? [], null, 2))
  }, [project, commitRulesDirty])

  return (
    <>
      <details className="nexus-project-detail-agent-section nexus-auto-dispatch-settings-card">
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>Auto-dispatch settings</h3>
          <span
            style={{
              marginLeft: '12px',
              fontSize: '0.8rem',
              color: autoDispatchEnabled ? '#10b981' : 'var(--text-secondary, #a0a0a0)'
            }}
          >
            {autoDispatchEnabled
              ? `● Enabled (${autoDispatchConcurrency} concurrent max)`
              : '○ Disabled'}
          </span>
        </summary>
        <p className="nexus-project-detail-harness-help" style={{ margin: '10px 0' }}>
          When enabled, queued tasks are automatically dispatched into sandboxed embedded sessions
          (powered by opencode) up to the concurrency limit without manual intervention.
        </p>

        <div
          className="nexus-auto-dispatch-form"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '14px',
            margin: '12px 0'
          }}
        >
          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Auto-Dispatch State</span>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                aria-label="Enable auto-dispatch"
                checked={autoDispatchEnabled}
                disabled={harnessBusy || autoDispatchSaving}
                onChange={(e) => setAutoDispatchEnabled(e.target.checked)}
              />
              <span
                style={{ fontSize: '0.85rem', color: autoDispatchEnabled ? '#10b981' : 'inherit' }}
              >
                {autoDispatchEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </label>
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Max Concurrent Sessions (1–4)</span>
            <input
              type="number"
              aria-label="Max concurrent embedded sessions"
              min={1}
              max={4}
              value={autoDispatchConcurrency}
              disabled={harnessBusy || autoDispatchSaving || !autoDispatchEnabled}
              onChange={(e) =>
                setAutoDispatchConcurrency(
                  Math.max(1, Math.min(4, parseInt(e.target.value, 10) || 1))
                )
              }
            />
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Queue Ready work automatically</span>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                aria-label="Automatically queue Ready work items"
                checked={autoQueueReadyWork}
                disabled={harnessBusy || autoDispatchSaving || !autoDispatchEnabled}
                onChange={(e) => setAutoQueueReadyWork(e.target.checked)}
              />
              <span>{autoQueueReadyWork ? 'Queued for you' : 'Queue by hand'}</span>
            </label>
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Close sessions with no changes</span>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                aria-label="Automatically accept finished sessions that committed nothing"
                checked={autoAcceptNoChangeSessions}
                disabled={harnessBusy || autoDispatchSaving || !autoDispatchEnabled}
                onChange={(e) => setAutoAcceptNoChangeSessions(e.target.checked)}
              />
              <span>{autoAcceptNoChangeSessions ? 'Closed for you' : 'Review by hand'}</span>
            </label>
          </label>

          {/* Independent of auto-dispatch: it only tidies the Board. */}
          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Auto-archive done tasks</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="number"
                min={0}
                max={3650}
                style={{ width: '5em' }}
                aria-label="Days after which done tasks are archived; 0 turns it off"
                value={autoArchiveDays}
                disabled={harnessBusy || autoDispatchSaving}
                onChange={(e) =>
                  setAutoArchiveDays(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                }
              />
              <span>{autoArchiveDays > 0 ? `days after done (checked hourly)` : 'Off'}</span>
            </span>
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Project AI Override</span>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                aria-label="Override AI provider and model for this project"
                checked={autoDispatchAiOverrideEnabled}
                disabled={harnessBusy || autoDispatchSaving}
                onChange={(e) => setAutoDispatchAiOverrideEnabled(e.target.checked)}
              />
              <span>
                {autoDispatchAiOverrideEnabled ? 'Override enabled' : 'Use Settings → AI'}
              </span>
            </label>
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Override Provider</span>
            <select
              aria-label="Project auto-dispatch provider override"
              value={autoDispatchProvider}
              disabled={harnessBusy || autoDispatchSaving || !autoDispatchAiOverrideEnabled}
              onChange={(e) => {
                const nextProvider = e.target.value
                setAutoDispatchProvider(nextProvider)
                if (nextProvider === 'openai') setAutoDispatchModel('gpt-4o')
                else if (nextProvider === 'anthropic')
                  setAutoDispatchModel('claude-3-5-sonnet-20240620')
                else if (nextProvider === 'google') setAutoDispatchModel('gemini-2.0-flash')
              }}
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="google">Google Gemini</option>
              <option value="custom">Custom Provider</option>
            </select>
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.85rem' }}
          >
            <span>Override Model</span>
            <input
              type="text"
              aria-label="Project auto-dispatch model override"
              value={autoDispatchModel}
              placeholder="e.g. gpt-4o"
              disabled={harnessBusy || autoDispatchSaving || !autoDispatchAiOverrideEnabled}
              onChange={(e) => setAutoDispatchModel(e.target.value)}
            />
          </label>
        </div>

        <p className="nexus-project-detail-harness-help" style={{ margin: '0 0 12px' }}>
          <strong>Queue Ready work automatically</strong> hands every Ready item to the queue as
          soon as it is ready, including work whose dependencies are still open — that work waits
          in the queue and starts on its own, so nobody has to come back to the board.{' '}
          <strong>Close sessions with no changes</strong> clears a finished session that committed
          nothing: no code is merged and your checkout is untouched, but the workspace slot is
          freed and the task settles complete so dependent work can move. Sessions with real
          commits always wait for you.
        </p>

        <p className="nexus-project-detail-harness-help" style={{ margin: '0 0 12px' }}>
          Provider and model normally inherit from <strong>Settings → AI</strong>. Enable the
          project override only when this project needs a different provider or model; credentials
          and endpoint configuration still come from Settings → AI.
        </p>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={harnessBusy || autoDispatchSaving}
            onClick={async () => {
              setAutoDispatchSaving(true)
              setHarnessError(null)
              try {
                const res = await window.nexusAPI.updateProjectAutoDispatchConfig(id, {
                  enabled: autoDispatchEnabled,
                  maxConcurrentEmbeddedSessions: autoDispatchEnabled ? autoDispatchConcurrency : 0,
                  aiOverrideEnabled: autoDispatchAiOverrideEnabled,
                  autoQueueReadyWork: autoDispatchEnabled && autoQueueReadyWork,
                  autoAcceptNoChangeSessions: autoDispatchEnabled && autoAcceptNoChangeSessions,
                  autoArchiveDoneAfterDays: autoArchiveDays,
                  defaultProvider: autoDispatchProvider,
                  defaultModel: autoDispatchModel.trim()
                })
                if (res.ok) {
                  setAutoDispatchNotice('Settings saved')
                  setTimeout(() => setAutoDispatchNotice(null), 2500)
                } else {
                  setHarnessError(res.error)
                }
              } catch (err) {
                setHarnessError(
                  err instanceof Error ? err.message : 'Failed to save auto-dispatch settings'
                )
              } finally {
                setAutoDispatchSaving(false)
              }
            }}
          >
            {autoDispatchSaving ? 'Saving…' : 'Save auto-dispatch settings'}
          </button>
          {autoDispatchNotice && (
            <span style={{ color: '#10b981', fontSize: '0.85rem', fontWeight: 600 }}>
              {autoDispatchNotice}
            </span>
          )}
        </div>
      </details>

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
              disabled={harnessBusy || !isHarnessPort(automationPort)}
              title="Copies the base URL, project id, and bearer token needed to call the automation API"
              onClick={async () => {
                if (!isHarnessPort(automationPort)) return
                const r = await window.nexusAPI.copyText(
                  [
                    `Base URL: ${buildAutomationBaseUrl(automationPort, project.id)}`,
                    `Project ID: ${project.id}`,
                    `Authorization: Bearer ${project.automationToken}`,
                    '',
                    'First call GET /help (with the Authorization header) to see the available routes and how to use them.'
                  ].join('\n')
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

      <details
        className="nexus-project-detail-agent-section"
        open={harnessState.filePresence.length > 0 || undefined}
      >
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>File Presence</h3>
        </summary>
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
      </details>

      <details className="nexus-project-detail-agent-section">
        <summary style={{ cursor: 'pointer' }}>
          <h3 style={{ display: 'inline' }}>Snapshots &amp; Recovery</h3>
        </summary>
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
      </details>
    </>
  )
}
