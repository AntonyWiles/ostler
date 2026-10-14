import { useState } from 'react'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../../../context/NexusContext'
import { useFeatures } from '../../../navigation/features'
import { Badge, Button, Switch, TextArea } from '../../../ui'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'
import { t } from '@shared/i18n'
import { formatRelativeTime } from '@shared/format'
import { Trans } from '../../../i18n/Trans'

/**
 * Settings › Advanced: file activity (the watcher), Git polling, ports and
 * developer notes. Technical words are allowed here and nowhere else.
 */
export function AdvancedSection() {
  const { config, saveConfig } = useSettings()
  const features = useFeatures()

  return (
    <>
      <FileActivityStatus />
      <FileActivitySettings />

      <SettingsGroup
        title={t('settings:advancedSection.git')}
        description={t('settings:advancedSection.projectsWhoseFolderGit')}
      >
        <Switch
          label={t('settings:advancedSection.readGitHistory')}
          checked={config.git.enabled}
          onChange={(event) => void saveConfig({ git: { enabled: event.target.checked } })}
        />
        <CommittedNumberField
          label={t('settings:advancedSection.checkNewCommitsEvery')}
          unit={t('common:unit.seconds')}
          min={5}
          max={120}
          step={5}
          value={Math.round(config.git.pollIntervalMs / 1000)}
          disabled={!config.git.enabled}
          onCommit={(seconds) => void saveConfig({ git: { pollIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label={t('settings:advancedSection.commitsReadTime')}
          min={10}
          max={200}
          step={10}
          value={config.git.maxCommitsToFetch}
          disabled={!config.git.enabled}
          onCommit={(maxCommitsToFetch) => void saveConfig({ git: { maxCommitsToFetch } })}
        />
      </SettingsGroup>

      {features.ai && (
        <SettingsGroup
          title={t('settings:advancedSection.nexusAi')}
          description={t('settings:advancedSection.contextSizeDescription')}
        >
          <CommittedNumberField
            label={t('settings:advancedSection.aiContextSize')}
            unit={t('settings:advancedSection.tokens')}
            min={8_000}
            max={2_000_000}
            step={1_000}
            value={config.ai.contextTokens}
            hint={t('settings:advancedSection.contextSizeHint')}
            onCommit={(contextTokens) => void saveConfig({ ai: { contextTokens } })}
          />
        </SettingsGroup>
      )}

      {features.agents && (
        <SettingsGroup
          title={t('settings:advancedSection.ports')}
          description={t('settings:advancedSection.listensThesePortsComputer')}
        >
          <CommittedNumberField
            label={t('settings:advancedSection.agentApiHarnessPort')}
            min={1024}
            max={65535}
            value={config.harness.port}
            hint={t('settings:advancedSection.changingRestartsAgentApi')}
            onCommit={(port) => void saveConfig({ harness: { port } })}
          />
        </SettingsGroup>
      )}

      {features.agents && (
        <SettingsGroup
          title={t('settings:advancedSection.versionHistory')}
          description={t('settings:advancedSection.versionHistoryDescription')}
        >
          <Switch
            label={t('settings:advancedSection.manageHistoryMyself')}
            hint={t('settings:advancedSection.manageHistoryMyselfHint')}
            checked={!config.history.saveMyEdits}
            onChange={(event) =>
              void saveConfig({ history: { saveMyEdits: !event.target.checked } })
            }
          />
        </SettingsGroup>
      )}

      <SettingsGroup title={t('settings:advancedSection.developer')}>
        <p className="nexus-settings-text">
          <Trans
            i18nKey="settings:advancedSection.developerLogs"
            values={{ aiLog: 'logs/ai-calls.log', mainLog: 'logs/main.log' }}
            components={{ code: <code /> }}
          />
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
      title={t('settings:advancedSection.fileActivity')}
      description={t('settings:advancedSection.noticesWhenFilesChange')}
    >
      {watched.length === 0 ? (
        <p className="nexus-settings-hint">{t('settings:advancedSection.noProjectHasLinked')}</p>
      ) : (
        <ul
          className="nexus-settings-list"
          aria-label={t('settings:advancedSection.fileActivityProject')}
        >
          {watched.map((project) => {
            const status = watcherStatus?.projects.find((entry) => entry.projectId === project.id)
            const watching = status?.watching ?? false
            return (
              <li key={project.id} className="nexus-settings-list-row">
                <span className="nexus-settings-list-name">{project.name}</span>
                <Badge tone={status?.error ? 'danger' : watching ? 'success' : 'neutral'}>
                  {status?.error
                    ? t('settings:advancedSection.error')
                    : watching
                      ? t('settings:advancedSection.watching')
                      : t('settings:advancedSection.paused')}
                </Badge>
                <span className="nexus-settings-hint">
                  {status?.lastEvent
                    ? t('settings:advancedSection.lastChange', {
                        when: formatRelativeTime(status.lastEvent)
                      })
                    : t('settings:advancedSection.noChangesSeenYet')}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === project.id}
                  aria-label={
                    watching
                      ? t('settings:advancedSection.pauseFileActivity', {
                          projectName: project.name
                        })
                      : t('settings:advancedSection.resumeFileActivity', {
                          projectName: project.name
                        })
                  }
                  onClick={() => void toggle(project.id, watching)}
                >
                  {watching
                    ? t('settings:advancedSection.pause')
                    : t('settings:advancedSection.resume')}
                </Button>
                {status?.error && (
                  <details className="nexus-settings-details nexus-settings-list-detail">
                    <summary>{t('settings:advancedSection.details')}</summary>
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
    <SettingsGroup title={t('settings:advancedSection.fileActivitySettings')}>
      <TextArea
        label={t('settings:advancedSection.filesFoldersIgnore')}
        hint={t('settings:advancedSection.onePatternPerLine')}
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
        label={t('settings:advancedSection.checkChangesEvery')}
        unit={t('common:unit.ms')}
        min={500}
        max={10000}
        step={100}
        value={watcher.pollingIntervalMs}
        onCommit={(pollingIntervalMs) => void saveConfig({ watcher: { pollingIntervalMs } })}
      />
      <CommittedNumberField
        label={t('settings:advancedSection.groupChangesMadeWithin')}
        unit={t('common:unit.ms')}
        min={100}
        max={2000}
        step={100}
        value={watcher.debounceMs}
        onCommit={(debounceMs) => void saveConfig({ watcher: { debounceMs } })}
      />
      <CommittedNumberField
        label={t('settings:advancedSection.ignoreFilesLargerThan')}
        unit={t('common:unit.MB')}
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
