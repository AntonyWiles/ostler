import type { AccentSetting, DensitySetting, ThemeSetting } from '@shared/nexus-api'
import { accentTokens } from '../../ui/theme/accent'
import { useAppearance, type AppearanceSettings } from '../../ui/theme/ThemeProvider'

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
  { value: 'nexus', label: 'Nexus blue' },
  { value: 'windows', label: 'Windows accent colour' }
]

function ChoiceGroup<K extends keyof AppearanceSettings>({
  name,
  legend,
  hint,
  choices,
  value,
  onChange
}: {
  name: K
  legend: string
  hint?: string
  choices: Choice<AppearanceSettings[K]>[]
  value: AppearanceSettings[K]
  onChange(value: AppearanceSettings[K]): void
}) {
  const hintId = hint ? `appearance-${name}-hint` : undefined
  return (
    <fieldset
      className="nexus-settings-form-group nexus-appearance-group"
      aria-describedby={hintId}
    >
      <legend>{legend}</legend>
      <div className="nexus-appearance-choices">
        {choices.map((choice) => (
          <label key={choice.value} className="nexus-appearance-choice">
            <input
              type="radio"
              name={`appearance-${name}`}
              value={choice.value}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
            />
            {choice.label}
          </label>
        ))}
      </div>
      {hint && (
        <p id={hintId} className="nexus-settings-hint">
          {hint}
        </p>
      )}
    </fieldset>
  )
}

/** Theme, density and accent (P2.1). Saved in `ui` and applied at once. */
export function AppearanceSettingsPanel() {
  const { theme, density, accent, resolvedTheme, windowsAccent, setAppearance } = useAppearance()
  const windowsAccentUnusable =
    accent === 'windows' && accentTokens(windowsAccent, resolvedTheme) === null

  return (
    <div className="nexus-settings-section">
      <h2>Appearance</h2>
      <ChoiceGroup
        name="theme"
        legend="Theme"
        hint="System follows Windows' light or dark mode. Light is a preview: some screens are still dark until they are restyled."
        choices={THEME_CHOICES}
        value={theme}
        onChange={(value) => void setAppearance({ theme: value })}
      />
      <ChoiceGroup
        name="density"
        legend="Density"
        hint="Compact makes text and controls smaller so more fits on screen."
        choices={DENSITY_CHOICES}
        value={density}
        onChange={(value) => void setAppearance({ density: value })}
      />
      <ChoiceGroup
        name="accent"
        legend="Accent colour"
        hint={
          windowsAccentUnusable
            ? 'Your Windows accent colour cannot be made readable with white text, so Nexus blue is used.'
            : 'The Windows accent colour is darkened or lightened where needed so text on it stays readable.'
        }
        choices={ACCENT_CHOICES}
        value={accent}
        onChange={(value) => void setAppearance({ accent: value })}
      />
    </div>
  )
}
