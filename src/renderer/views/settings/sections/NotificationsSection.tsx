import { BRAND } from '@shared/brand'
import type { DueReminderMode } from '@shared/nexus-api'
import { isClockTime } from '@shared/reminder-settings'
import { Select, Switch, TextField } from '../../../ui'
import { useFeatures } from '../../../navigation/features'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'

const DUE_REMINDER_OPTIONS: { value: DueReminderMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'dueDate', label: 'On the due date' },
  { value: 'dayBefore', label: 'The day before' },
  { value: 'both', label: 'The day before and on the due date' }
]

/** A time field that saves a whole `HH:MM` once it is one. */
function TimeField({
  label,
  hint,
  value,
  disabled,
  onCommit
}: {
  label: string
  hint?: string
  value: string
  disabled?: boolean
  onCommit: (value: string) => void
}) {
  return (
    <TextField
      label={label}
      hint={hint}
      type="time"
      className="settings-time-field"
      value={value}
      disabled={disabled}
      onChange={(event) => {
        if (isClockTime(event.target.value) && event.target.value !== value)
          onCommit(event.target.value)
      }}
    />
  )
}

/** Settings › Notifications: reminders, quiet hours and which Windows notifications to show. */
export function NotificationsSection() {
  return (
    <>
      <RemindersGroup />
      <DesktopGroup />
    </>
  )
}

/** Reminders (P5.6). */
function RemindersGroup() {
  const { config, saveConfig } = useSettings()
  const notifications = config.notifications
  return (
    <SettingsGroup
      title="Reminders"
      description={`Reminders arrive as a Windows notification and in your Inbox. They fire only while ${BRAND.name} is running; any that come due while it is closed arrive together when it next starts.`}
    >
      <Select
        label="Remind me about due tasks"
        value={notifications.dueReminders}
        onChange={(event) =>
          void saveConfig({
            notifications: { dueReminders: event.target.value as DueReminderMode }
          })
        }
        options={DUE_REMINDER_OPTIONS}
      />
      <TimeField
        label="At"
        hint="Your local time."
        value={notifications.reminderTime}
        disabled={notifications.dueReminders === 'off'}
        onCommit={(reminderTime) => void saveConfig({ notifications: { reminderTime } })}
      />
      <Switch
        label="Quiet hours"
        hint="No Windows notifications between these times. Inbox items still arrive."
        checked={notifications.quietHoursEnabled}
        onChange={(event) =>
          void saveConfig({ notifications: { quietHoursEnabled: event.target.checked } })
        }
      />
      <TimeField
        label="Quiet from"
        value={notifications.quietHoursStart}
        disabled={!notifications.quietHoursEnabled}
        onCommit={(quietHoursStart) => void saveConfig({ notifications: { quietHoursStart } })}
      />
      <TimeField
        label="Until"
        value={notifications.quietHoursEnd}
        disabled={!notifications.quietHoursEnabled}
        onCommit={(quietHoursEnd) => void saveConfig({ notifications: { quietHoursEnd } })}
      />
    </SettingsGroup>
  )
}

function DesktopGroup() {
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
      <Switch
        label="When a reminder fires"
        checked={notifications.onReminder}
        disabled={off}
        onChange={(event) =>
          void saveConfig({ notifications: { onReminder: event.target.checked } })
        }
      />
      <Switch
        label="When a blocker is reported"
        checked={notifications.onBlocker}
        disabled={off}
        onChange={(event) =>
          void saveConfig({ notifications: { onBlocker: event.target.checked } })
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
      {features.agents && (
        <Switch
          label="When an agent asks a question"
          checked={notifications.onAgentQuestion}
          disabled={off}
          onChange={(event) =>
            void saveConfig({ notifications: { onAgentQuestion: event.target.checked } })
          }
        />
      )}
      {features.agents && (
        <Switch
          label="When an agent's work is waiting for review"
          checked={notifications.onReviewWaiting}
          disabled={off}
          onChange={(event) =>
            void saveConfig({ notifications: { onReviewWaiting: event.target.checked } })
          }
        />
      )}
    </SettingsGroup>
  )
}
