import './NewProjectWizard.css'

/** Names for the project palette, so a colour swatch has an accessible name. */
const COLOR_NAMES: Record<string, string> = {
  '#3b82f6': 'Blue',
  '#8b5cf6': 'Violet',
  '#ec4899': 'Pink',
  '#f59e0b': 'Amber',
  '#10b981': 'Emerald',
  '#ef4444': 'Red',
  '#06b6d4': 'Cyan',
  '#f97316': 'Orange',
  '#84cc16': 'Lime',
  '#6366f1': 'Indigo'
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
      <legend>Colour</legend>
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
