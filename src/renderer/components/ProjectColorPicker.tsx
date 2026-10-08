import './NewProjectWizard.css'
import { t } from '@shared/i18n'

/** Names for the project palette, so a colour swatch has an accessible name. */
const COLOR_NAMES: Record<string, string> = {
  get '#3b82f6'() {
    return t('projects:projectColorPicker.blue')
  },
  get '#8b5cf6'() {
    return t('projects:projectColorPicker.violet')
  },
  get '#ec4899'() {
    return t('projects:projectColorPicker.pink')
  },
  get '#f59e0b'() {
    return t('projects:projectColorPicker.amber')
  },
  get '#10b981'() {
    return t('projects:projectColorPicker.emerald')
  },
  get '#ef4444'() {
    return t('projects:projectColorPicker.red')
  },
  get '#06b6d4'() {
    return t('projects:projectColorPicker.cyan')
  },
  get '#f97316'() {
    return t('projects:projectColorPicker.orange')
  },
  get '#84cc16'() {
    return t('projects:projectColorPicker.lime')
  },
  get '#6366f1'() {
    return t('projects:projectColorPicker.indigo')
  }
}

export function projectColorName(color: string): string {
  return COLOR_NAMES[color.toLowerCase()] ?? color
}

interface ProjectColorPickerProps {
  /** The palette, from main (`PROJECT_COLORS` via getNewProjectDefaults). */
  colors: string[]
  value: string
  onChange: (color: string) => void
  /** Groups the radios; unique per form. */
  name: string
}

/**
 * The project colour swatches: native radios with names, so they are
 * keyboard and screen-reader usable. Used by the new-project wizard and the
 * sidebar's Colour dialog.
 */
export function ProjectColorPicker({ colors, value, onChange, name }: ProjectColorPickerProps) {
  return (
    <fieldset className="nexus-newproject-colors">
      <legend>{t('projects:projectColorPicker.colour')}</legend>
      {colors.map((option) => (
        <label key={option} className="nexus-newproject-color">
          <input
            type="radio"
            name={name}
            checked={value === option}
            onChange={() => onChange(option)}
            aria-label={projectColorName(option)}
          />
          <span style={{ backgroundColor: option }} aria-hidden="true" />
        </label>
      ))}
    </fieldset>
  )
}
