import { Switch } from '../../../ui'
import { useFeatures } from '../../../navigation/features'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'

/** Settings › Notifications: which Windows notifications to show. */
export function NotificationsSection() {
  const { config, saveConfig } = useSettings()
  const features = useFeatures()
  const notifications = config.notifications
  const off = !notifications.enabled

  return (
    <SettingsGroup
      title="Desktop notifications"
      description="Notifications appear in the corner of your screen and in the Windows notification centre."
    >
      <Switch
        label="Show notifications"
        checked={notifications.enabled}
        onChange={(event) => void saveConfig({ notifications: { enabled: event.target.checked } })}
      />
      <Switch
        label="When a build fails"
        hint="For projects with a linked folder."
        checked={notifications.onBuildFailure}
        disabled={off}
        onChange={(event) =>
          void saveConfig({ notifications: { onBuildFailure: event.target.checked } })
        }
      />
      <Switch
        label="When many files change at once"
        hint="For projects with a linked folder."
        checked={notifications.onLargeChangeset}
        disabled={off}
        onChange={(event) =>
          void saveConfig({ notifications: { onLargeChangeset: event.target.checked } })
        }
      />
      <CommittedNumberField
        label="Many files means at least"
        unit="files"
        min={5}
        max={100}
        step={5}
        value={notifications.largeChangesetThreshold}
        disabled={off || !notifications.onLargeChangeset}
        onCommit={(largeChangesetThreshold) =>
          void saveConfig({ notifications: { largeChangesetThreshold } })
        }
      />
      {features.agents && (
        <Switch
          label="When an agent starts or finishes"
          checked={notifications.onAgentSessionChange}
          disabled={off}
          onChange={(event) =>
            void saveConfig({ notifications: { onAgentSessionChange: event.target.checked } })
          }
        />
      )}
    </SettingsGroup>
  )
}
