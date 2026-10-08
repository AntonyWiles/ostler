import type {
  AccentSetting,
  DensitySetting,
  StartPageSetting,
  ThemeSetting
} from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { Radio, RadioGroup } from '../../../ui'
import { accentTokens } from '../../../ui/theme/accent'
import { useAppearance } from '../../../ui/theme/ThemeProvider'
import { SettingsGroup, useSettings } from '../settings-form'

interface Choice<T extends string> {
  value: T
  label: string
}

// Light stays "preview" until P4.3 has moved every screen onto the tokens:
// feature screens still hold hard-coded dark colours.
const THEME_CHOICES: Choice<ThemeSetting>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light (preview)' },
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

/** Settings › General: appearance (P2.1) and where the app opens. */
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
          hint="System follows Windows' light or dark mode. Light is a preview: some screens are still dark until they are restyled."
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
    </>
  )
}
