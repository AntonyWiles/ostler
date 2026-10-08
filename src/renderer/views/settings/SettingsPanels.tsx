import { CopyDiagnosticsButton } from '../../components/CopyDiagnosticsButton'
import type { DatabaseStats, RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { formatBytes } from '../../utils/format'
import { useConfirm, useToast } from '../../ui'

type SaveConfig = (updates: RendererConfigUpdate) => Promise<void>

export interface ConfigPanelProps {
  config: RendererConfig
  saveConfig: SaveConfig
}

interface ToggleSettingProps {
  label: string
  checked: boolean
  disabled?: boolean
  onChange(checked: boolean): void
}

export function ToggleSetting({ label, checked, disabled, onChange }: ToggleSettingProps) {
  return (
    <div className="nexus-settings-form-group nexus-settings-switch-group">
      <label>{label}</label>
      <label className="nexus-settings-toggle">
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="nexus-settings-slider"></span>
      </label>
    </div>
  )
}

interface RangeSettingProps {
  label: string
  min: number
  max: number
  step: number
  value: number
  disabled?: boolean
  onChange(value: number): void
}

function RangeSetting({ label, min, max, step, value, disabled, onChange }: RangeSettingProps) {
  return (
    <div className="nexus-settings-form-group">
      <label>{label}</label>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(parseInt(event.target.value, 10))}
      />
    </div>
  )
}

export function WatcherSettingsPanel({ config, saveConfig }: ConfigPanelProps) {
  const watcher = config.watcher
  return (
    <div className="nexus-settings-section">
      <h2>File Watcher Settings</h2>

      <div className="nexus-settings-form-group">
        <label>Global Ignore Patterns (one per line)</label>
        <textarea
          aria-label="Global Ignore Patterns"
          value={watcher?.ignorePatterns?.join('\n') || ''}
          onChange={(event) =>
            void saveConfig({ watcher: { ignorePatterns: event.target.value.split('\n') } })
          }
        />
      </div>

      <RangeSetting
        label={`Polling Interval: ${watcher?.pollingIntervalMs || 2000}ms`}
        min={500}
        max={10000}
        step={100}
        value={watcher?.pollingIntervalMs || 2000}
        onChange={(pollingIntervalMs) => void saveConfig({ watcher: { pollingIntervalMs } })}
      />
      <RangeSetting
        label={`Debounce Window: ${watcher?.debounceMs || 500}ms`}
        min={100}
        max={2000}
        step={100}
        value={watcher?.debounceMs || 500}
        onChange={(debounceMs) => void saveConfig({ watcher: { debounceMs } })}
      />

      <div className="nexus-settings-form-group">
        <label>Max File Size (Bytes)</label>
        <input
          type="number"
          aria-label="Max File Size (Bytes)"
          value={watcher?.maxFileSize || 10485760}
          onChange={(event) =>
            void saveConfig({ watcher: { maxFileSize: parseInt(event.target.value, 10) } })
          }
        />
      </div>
    </div>
  )
}

export function HarnessSettingsPanel({ config, saveConfig }: ConfigPanelProps) {
  const harness = config.harness
  const enabled = harness?.enabled ?? true
  const controlsDisabled = !harness?.enabled
  return (
    <div className="nexus-settings-section">
      <h2>Harness Automation</h2>
      <p>
        Nexus runs the agent harness as a local HTTP API — AI agent sessions connect to it directly
        to claim tasks, lock files, and report status. This tab controls the API, Nexus's own
        coordination reporting, and each project's harness setup. Live execution state lives in
        Planning.
      </p>

      <ToggleSetting
        label="Enable Harness Monitoring"
        checked={enabled}
        onChange={(value) => void saveConfig({ harness: { enabled: value } })}
      />

      <div className="nexus-settings-form-group">
        <label>Harness API Port: {harness?.port || 8934}</label>
        <input
          type="number"
          aria-label="Harness API Port"
          min={1024}
          max={65535}
          value={harness?.port || 8934}
          onChange={(event) => {
            const port = parseInt(event.target.value, 10)
            if (Number.isFinite(port)) void saveConfig({ harness: { port } })
          }}
          disabled={controlsDisabled}
        />
        <p className="nexus-settings-help-text">
          Loopback-only (127.0.0.1). Changing this restarts the harness API.
        </p>
      </div>

      <RangeSetting
        label={`State Poll Interval: ${harness?.pollIntervalMs || 10000}ms`}
        min={1000}
        max={60000}
        step={1000}
        value={harness?.pollIntervalMs || 10000}
        disabled={controlsDisabled}
        onChange={(pollIntervalMs) => void saveConfig({ harness: { pollIntervalMs } })}
      />
      <RangeSetting
        label={`Report Interval: ${Math.round((harness?.reportIntervalMs || 60000) / 1000)}s`}
        min={10000}
        max={300000}
        step={10000}
        value={harness?.reportIntervalMs || 60000}
        disabled={controlsDisabled}
        onChange={(reportIntervalMs) => void saveConfig({ harness: { reportIntervalMs } })}
      />
      <RangeSetting
        label={`Stale Session Threshold: ${Math.round((harness?.staleSessionThresholdMs || 1800000) / 60000)}m`}
        min={300000}
        max={7200000}
        step={300000}
        value={harness?.staleSessionThresholdMs || 1800000}
        disabled={controlsDisabled}
        onChange={(staleSessionThresholdMs) =>
          void saveConfig({ harness: { staleSessionThresholdMs } })
        }
      />
      <RangeSetting
        label={`Keep Reports: ${harness?.reportRetentionDays || 30} days`}
        min={1}
        max={90}
        step={1}
        value={harness?.reportRetentionDays || 30}
        disabled={controlsDisabled}
        onChange={(reportRetentionDays) => void saveConfig({ harness: { reportRetentionDays } })}
      />
    </div>
  )
}

export function NotificationSettingsPanel({ config, saveConfig }: ConfigPanelProps) {
  const notifications = config.notifications
  const enabled = notifications?.enabled ?? true
  const controlsDisabled = !notifications?.enabled
  return (
    <div className="nexus-settings-section">
      <h2>Notification Preferences</h2>
      <ToggleSetting
        label="Enable Notifications"
        checked={enabled}
        onChange={(value) => void saveConfig({ notifications: { enabled: value } })}
      />
      <ToggleSetting
        label="Build Failures"
        checked={notifications?.onBuildFailure ?? true}
        disabled={controlsDisabled}
        onChange={(onBuildFailure) => void saveConfig({ notifications: { onBuildFailure } })}
      />
      <ToggleSetting
        label="Large Changesets"
        checked={notifications?.onLargeChangeset ?? true}
        disabled={controlsDisabled}
        onChange={(onLargeChangeset) => void saveConfig({ notifications: { onLargeChangeset } })}
      />
      <RangeSetting
        label={`Large Changeset Threshold: ${notifications?.largeChangesetThreshold || 20} files`}
        min={5}
        max={100}
        step={5}
        value={notifications?.largeChangesetThreshold || 20}
        disabled={controlsDisabled}
        onChange={(largeChangesetThreshold) =>
          void saveConfig({ notifications: { largeChangesetThreshold } })
        }
      />
      <ToggleSetting
        label="Agent Session Changes"
        checked={notifications?.onAgentSessionChange ?? true}
        disabled={controlsDisabled}
        onChange={(onAgentSessionChange) =>
          void saveConfig({ notifications: { onAgentSessionChange } })
        }
      />
    </div>
  )
}

export function GitSettingsPanel({ config, saveConfig }: ConfigPanelProps) {
  const git = config.git
  const enabled = git?.enabled ?? true
  return (
    <div className="nexus-settings-section">
      <h2>Git Integration</h2>
      <ToggleSetting
        label="Enable Git Monitoring"
        checked={enabled}
        onChange={(value) => void saveConfig({ git: { enabled: value } })}
      />
      <RangeSetting
        label={`Poll Interval: ${git?.pollIntervalMs || 30000}ms`}
        min={5000}
        max={120000}
        step={5000}
        value={git?.pollIntervalMs || 30000}
        disabled={!enabled}
        onChange={(pollIntervalMs) => void saveConfig({ git: { pollIntervalMs } })}
      />
      <RangeSetting
        label={`Max Commits to Fetch: ${git?.maxCommitsToFetch || 50}`}
        min={10}
        max={200}
        step={10}
        value={git?.maxCommitsToFetch || 50}
        disabled={!enabled}
        onChange={(maxCommitsToFetch) => void saveConfig({ git: { maxCommitsToFetch } })}
      />
    </div>
  )
}

interface DatabaseSettingsPanelProps {
  stats: DatabaseStats | null
  onReload(): void
}

export function DatabaseSettingsPanel({ stats, onReload }: DatabaseSettingsPanelProps) {
  const confirm = useConfirm()
  const { toast } = useToast()
  const pruneDatabase = async () => {
    const ok = await confirm({
      title: 'Prune events older than 30 days?',
      body: 'Watch, Git and harness events older than 30 days are deleted permanently.',
      confirmLabel: 'Prune events',
      tone: 'danger'
    })
    if (!ok) return
    const result = await window.nexusAPI.pruneDatabase(30)
    if (result.ok) {
      toast({ title: `Pruned ${result.value.deletedCount} events.`, tone: 'success' })
      onReload()
    } else {
      toast({ title: 'Could not prune events', body: result.error, tone: 'danger' })
    }
  }

  return (
    <div className="nexus-settings-section">
      <h2>Database Management</h2>
      <div className="nexus-settings-stats-grid">
        <StatCard label="Database Size" value={stats ? formatBytes(stats.sizeBytes) : '...'} />
        <StatCard label="Watch Events" value={stats?.watchEventCount || 0} />
        <StatCard label="Git Events" value={stats?.gitEventCount || 0} />
        <StatCard label="Conversations" value={stats?.conversationCount || 0} />
      </div>
      <div className="nexus-settings-db-actions">
        <button className="nexus-settings-btn-danger" onClick={() => void pruneDatabase()}>
          Prune Older than 30 Days
        </button>
      </div>
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="nexus-settings-stat-card">
      <span className="nexus-settings-stat-label">{label}</span>
      <span className="nexus-settings-stat-value">{value}</span>
    </div>
  )
}

export function AboutSettingsPanel() {
  return (
    <div className="nexus-settings-section nexus-settings-about">
      <h2>About {BRAND.fullName}</h2>
      <div className="nexus-settings-about-content">
        <h3>{BRAND.fullName}</h3>
        <p className="nexus-settings-version">Version 0.1.0</p>
        <p className="nexus-settings-description">
          <strong>Read-only monitoring dashboard — never modifies project files.</strong>
        </p>
        <div className="nexus-settings-stack">
          <h4>Stack</h4>
          <ul>
            <li>Electron 43 (Context Isolated, Sandboxed)</li>
            <li>React 19 & TypeScript 5.8</li>
            <li>Vite 6 + electron-vite 3</li>
            <li>Data Path: configured by the deployment environment</li>
          </ul>
        </div>
        <div className="nexus-settings-diagnostics">
          <h4>Diagnostics</h4>
          <p className="nexus-settings-help-text">
            Copies versions, counts and the end of the log for a bug report. Your name, keys and
            tokens are removed, and project names are never included. Nothing is sent anywhere.
          </p>
          <CopyDiagnosticsButton />
        </div>
      </div>
    </div>
  )
}
