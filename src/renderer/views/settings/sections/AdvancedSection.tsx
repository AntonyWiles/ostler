import { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../../../context/NexusContext'
import { useFeatures } from '../../../navigation/features'
import { Badge, Button, Switch, TextArea } from '../../../ui'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'

/**
 * Settings › Advanced: file activity (the watcher), Git polling, ports and
 * developer notes. Technical words are allowed here and nowhere else
 * (information-architecture.md, "Glossary").
 */
export function AdvancedSection() {
  const { config, saveConfig } = useSettings()
  const features = useFeatures()

  return (
    <>
      <FileActivityStatus />
      <FileActivitySettings />

      <SettingsGroup
        title="Git"
        description={`For projects whose folder is a Git repository, ${BRAND.name} reads new commits. It never commits or changes your branches.`}
      >
        <Switch
          label="Read Git history"
          checked={config.git.enabled}
          onChange={(event) => void saveConfig({ git: { enabled: event.target.checked } })}
        />
        <CommittedNumberField
          label="Check for new commits every"
          unit="seconds"
          min={5}
          max={120}
          step={5}
          value={Math.round(config.git.pollIntervalMs / 1000)}
          disabled={!config.git.enabled}
          onCommit={(seconds) => void saveConfig({ git: { pollIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label="Commits to read at a time"
          min={10}
          max={200}
          step={10}
          value={config.git.maxCommitsToFetch}
          disabled={!config.git.enabled}
          onCommit={(maxCommitsToFetch) => void saveConfig({ git: { maxCommitsToFetch } })}
        />
      </SettingsGroup>

      {features.agents && (
        <SettingsGroup
          title="Ports"
          description={`${BRAND.name} listens on these ports on this computer only (127.0.0.1), and only while agents are on.`}
        >
          <CommittedNumberField
            label="Agent API (harness) port"
            min={1024}
            max={65535}
            value={config.harness.port}
            hint="Changing it restarts the agent API. Connected agents must reconnect."
            onCommit={(port) => void saveConfig({ harness: { port } })}
          />
          <CommittedNumberField
            label="Automation API port"
            min={1024}
            max={65535}
            value={config.automationApi.port}
            disabled={!config.automationApi.enabled}
            hint={
              config.automationApi.enabled
                ? undefined
                : 'Turn the automation API on in Settings › Agents first.'
            }
            onCommit={(port) => void saveConfig({ automationApi: { port } })}
          />
        </SettingsGroup>
      )}

      <SettingsGroup title="Developer">
        <p className="nexus-settings-text">
          In development builds, every AI call {BRAND.name} makes, including the built-in
          agent&apos;s (opencode), is written in full to <code>logs/ai-calls.log</code> in the
          source folder. Released builds never write it. Errors always go to{' '}
          <code>logs/main.log</code> in {BRAND.name}&apos;s data folder, and Settings › About › Copy
          diagnostics copies a redacted summary to share.
        </p>
      </SettingsGroup>
    </>
  )
}

/** What each project's file watcher is doing, and its last error (moved from the status bar). */
function FileActivityStatus() {
  const { projects, watcherStatus } = useNexus()
  const [busy, setBusy] = useState<string | null>(null)
  const watched = projects.filter((project) => project.enabled && projectFolder(project) !== null)

  const toggle = async (projectId: string, watching: boolean) => {
    setBusy(projectId)
    try {
      if (watching) await window.nexusAPI.pauseWatcher(projectId)
      else await window.nexusAPI.resumeWatcher(projectId)
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsGroup
      title="File activity"
      description={`${BRAND.name} notices when files change in a project's folder (the file watcher). It only reads; it never changes your files.`}
    >
      {watched.length === 0 ? (
        <p className="nexus-settings-hint">
          No project has a linked folder, so there is nothing to watch.
        </p>
      ) : (
        <ul className="nexus-settings-list" aria-label="File activity by project">
          {watched.map((project) => {
            const status = watcherStatus?.projects.find((entry) => entry.projectId === project.id)
            const watching = status?.watching ?? false
            return (
              <li key={project.id} className="nexus-settings-list-row">
                <span className="nexus-settings-list-name">{project.name}</span>
                <Badge tone={status?.error ? 'danger' : watching ? 'success' : 'neutral'}>
                  {status?.error ? 'Error' : watching ? 'Watching' : 'Paused'}
                </Badge>
                <span className="nexus-settings-hint">
                  {status?.lastEvent
                    ? `Last change ${formatDistanceToNow(new Date(status.lastEvent))} ago`
                    : 'No changes seen yet'}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === project.id}
                  aria-label={`${watching ? 'Pause' : 'Resume'} file activity for ${project.name}`}
                  onClick={() => void toggle(project.id, watching)}
                >
                  {watching ? 'Pause' : 'Resume'}
                </Button>
                {status?.error && (
                  <details className="nexus-settings-details nexus-settings-list-detail">
                    <summary>Details</summary>
                    <code>{status.error}</code>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </SettingsGroup>
  )
}

function FileActivitySettings() {
  const { config, saveConfig } = useSettings()
  const watcher = config.watcher
  const [patterns, setPatterns] = useState(watcher.ignorePatterns.join('\n'))

  return (
    <SettingsGroup title="File activity settings">
      <TextArea
        label="Files and folders to ignore"
        hint="One pattern per line, for example node_modules/** or *.log."
        value={patterns}
        rows={5}
        spellCheck={false}
        onChange={(event) => setPatterns(event.target.value)}
        onBlur={() => {
          const ignorePatterns = patterns
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
          if (ignorePatterns.join('\n') !== watcher.ignorePatterns.join('\n')) {
            void saveConfig({ watcher: { ignorePatterns } })
          }
        }}
      />
      <CommittedNumberField
        label="Check for changes every"
        unit="ms"
        min={500}
        max={10000}
        step={100}
        value={watcher.pollingIntervalMs}
        onCommit={(pollingIntervalMs) => void saveConfig({ watcher: { pollingIntervalMs } })}
      />
      <CommittedNumberField
        label="Group changes made within"
        unit="ms"
        min={100}
        max={2000}
        step={100}
        value={watcher.debounceMs}
        onCommit={(debounceMs) => void saveConfig({ watcher: { debounceMs } })}
      />
      <CommittedNumberField
        label="Ignore files larger than"
        unit="MB"
        min={1}
        max={1024}
        value={Math.round(watcher.maxFileSize / (1024 * 1024))}
        onCommit={(megabytes) =>
          void saveConfig({ watcher: { maxFileSize: megabytes * 1024 * 1024 } })
        }
      />
    </SettingsGroup>
  )
}
