import type {
  AccentSetting,
  DensitySetting,
  StartPageSetting,
  ThemeSetting
} from '@shared/nexus-api'
import { useState, type KeyboardEvent } from 'react'
import { BRAND } from '@shared/brand'
import { isValidHotkey } from '@shared/nexus-api'
import { Radio, RadioGroup, Switch, TextField } from '../../../ui'
import { useFeatures } from '../../../navigation/features'
import { accentTokens } from '../../../ui/theme/accent'
import { useAppearance } from '../../../ui/theme/ThemeProvider'
import { SettingsGroup, useSettings } from '../settings-form'

interface Choice<T extends string> {
  value: T
  label: string
}

const THEME_CHOICES: Choice<ThemeSetting>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

const DENSITY_CHOICES: Choice<DensitySetting>[] = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' }
]

const ACCENT_CHOICES: Choice<AccentSetting>[] = [
  { value: 'nexus', label: `${BRAND.name} blue` },
  { value: 'windows', label: 'Windows accent colour' }
]

const START_CHOICES: Choice<StartPageSetting>[] = [
  { value: 'home', label: 'Home' },
  { value: 'lastProject', label: 'The project you had open last' }
]

function ChoiceGroup<T extends string>({
  name,
  legend,
  hint,
  choices,
  value,
  onChange
}: {
  name: string
  legend: string
  hint?: string
  choices: Choice<T>[]
  value: T
  onChange(value: T): void
}) {
  return (
    <div className="nexus-settings-row">
      <RadioGroup legend={legend} orientation="horizontal">
        {choices.map((choice) => (
          <Radio
            key={choice.value}
            name={`settings-${name}`}
            value={choice.value}
            label={choice.label}
            checked={value === choice.value}
            onChange={() => onChange(choice.value)}
          />
        ))}
      </RadioGroup>
      {hint && <p className="nexus-settings-hint">{hint}</p>}
    </div>
  )
}

/**
 * A key the person presses rather than types: Ctrl or Alt (and Shift if they
 * like) with a letter, digit or function key, as an accelerator. Tab still
 * moves on, and Escape puts the saved key back.
 */
function HotkeyField({
  value,
  disabled,
  onCommit
}: {
  value: string
  disabled?: boolean
  onCommit(value: string): void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Tab') return
    event.preventDefault()
    if (event.key === 'Escape') {
      setDraft(null)
      setError(null)
      return
    }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return
    const key = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^Digit([0-9])$/.exec(event.code)?.[1]
    // Letters and digits by position, so Shift or a keyboard layout cannot change them.
    const name = key ?? event.key
    const parts = [
      ...(event.ctrlKey ? ['Ctrl'] : []),
      ...(event.altKey ? ['Alt'] : []),
      ...(event.shiftKey ? ['Shift'] : []),
      name.length === 1 ? name.toUpperCase() : name
    ]
    const accelerator = parts.join('+')
    setDraft(accelerator)
    if (!isValidHotkey(accelerator)) {
      setError('Use Ctrl or Alt with a letter, a number or a function key.')
      return
    }
    setError(null)
    setDraft(null)
    if (accelerator !== value) onCommit(accelerator)
  }
  return (
    <TextField
      label="Quick add key"
      hint="Select the box and press the keys you want, such as Ctrl+Alt+N."
      value={draft ?? value}
      error={error ?? undefined}
      disabled={disabled}
      readOnly
      onKeyDown={onKeyDown}
      onBlur={() => {
        setDraft(null)
        setError(null)
      }}
    />
  )
}

/** Settings › General › Windows (P8.2): the title bar, background mode, sign-in and the Quick add key. */
function WindowsGroup() {
  const { config, saveConfig } = useSettings()
  const features = useFeatures()
  const desktop = config.desktop
  return (
    <SettingsGroup title="Windows">
      <Switch
        label="Use the standard Windows title bar"
        hint={`Shows Windows' own title bar and menu bar instead of ${BRAND.name}'s. Applies the next time ${BRAND.name} starts.`}
        checked={desktop.nativeTitleBar}
        onChange={(event) => void saveConfig({ desktop: { nativeTitleBar: event.target.checked } })}
      />
      <Switch
        label={`Keep ${BRAND.name} running in the background, for reminders${features.agents ? ' and agents' : ''}`}
        hint={`Closing the window hides ${BRAND.name} in the notification area. To quit, use its icon there or File › Exit.`}
        checked={desktop.backgroundMode}
        onChange={(event) => void saveConfig({ desktop: { backgroundMode: event.target.checked } })}
      />
      <Switch
        label={`Start ${BRAND.name} when I sign in`}
        hint={
          desktop.backgroundMode
            ? `${BRAND.name} starts in the notification area, without opening its window.`
            : `${BRAND.name} opens its window when you sign in to Windows.`
        }
        checked={desktop.startAtLogin}
        onChange={(event) => void saveConfig({ desktop: { startAtLogin: event.target.checked } })}
      />
      <Switch
        label="Quick add from anywhere"
        hint={`A key that opens Quick add from any app, while ${BRAND.name} is running.`}
        checked={desktop.quickAddHotkeyEnabled}
        onChange={(event) =>
          void saveConfig({ desktop: { quickAddHotkeyEnabled: event.target.checked } })
        }
      />
      <HotkeyField
        value={desktop.quickAddHotkey}
        disabled={!desktop.quickAddHotkeyEnabled}
        onCommit={(quickAddHotkey) => void saveConfig({ desktop: { quickAddHotkey } })}
      />
    </SettingsGroup>
  )
}

/** Settings › General: appearance (P2.1), where the app opens, and Windows (P8.2). */
export function GeneralSection() {
  const { config, saveConfig, markSaved } = useSettings()
  const { theme, density, accent, resolvedTheme, windowsAccent, setAppearance } = useAppearance()
  const windowsAccentUnusable =
    accent === 'windows' && accentTokens(windowsAccent, resolvedTheme) === null

  // Appearance saves through the theme provider, so it applies at once.
  const saveAppearance = async (change: Parameters<typeof setAppearance>[0]) => {
    if (await setAppearance(change)) markSaved()
  }

  return (
    <>
      <SettingsGroup title="Appearance">
        <ChoiceGroup
          name="theme"
          legend="Theme"
          hint="System follows Windows' light or dark mode."
          choices={THEME_CHOICES}
          value={theme}
          onChange={(value) => void saveAppearance({ theme: value })}
        />
        <ChoiceGroup
          name="density"
          legend="Density"
          hint="Compact makes text and controls smaller so more fits on screen."
          choices={DENSITY_CHOICES}
          value={density}
          onChange={(value) => void saveAppearance({ density: value })}
        />
        <ChoiceGroup
          name="accent"
          legend="Accent colour"
          hint={
            windowsAccentUnusable
              ? `Your Windows accent colour can't be made readable with white text, so ${BRAND.name} blue is used.`
              : 'The Windows accent colour is darkened or lightened where needed so text on it stays readable.'
          }
          choices={ACCENT_CHOICES}
          value={accent}
          onChange={(value) => void saveAppearance({ accent: value })}
        />
      </SettingsGroup>

      <SettingsGroup title="Start-up">
        <ChoiceGroup
          name="start-page"
          legend={`When ${BRAND.name} starts, open`}
          hint="An archived or removed project opens Home instead."
          choices={START_CHOICES}
          value={config.ui.startPage}
          onChange={(startPage) => void saveConfig({ ui: { startPage } })}
        />
      </SettingsGroup>

      <WindowsGroup />
    </>
  )
}
