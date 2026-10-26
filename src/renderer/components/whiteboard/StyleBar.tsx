import { Fragment, type ReactNode } from 'react'
import { t } from '@shared/i18n'
import type { WhiteboardObjectInput } from '@shared/whiteboard/model'
import { Button, SegmentedControl } from '../../ui'
import { controlsFor, sharedValue, type StyleControl } from './style-controls'

export interface StyleBarProps {
  /** The selected objects. */
  objects: readonly WhiteboardObjectInput[]
  /** Sets one control's value on every selected object (one commit). */
  onPick(control: StyleControl, value: string): void
  /** Only these controls (by id): a drawing tool's settings for what it makes next. */
  only?: readonly string[]
  /** Shown after the controls: actions for the selection (Connect to…, prompt 10). */
  extra?: ReactNode
  /** Shown right after the colour swatches: Apply to the whole map (prompt 14). */
  swatchExtra?: ReactNode
}

/**
 * The style bar along the top of the board (plan `docs/plans/whiteboards/`,
 * prompt 06): only the controls that apply to every selected object, from
 * `STYLE_CONTROLS`. Swatches are buttons with their colour's name and
 * `aria-pressed`, an on/off setting is one `aria-pressed` button, and the
 * rest are segmented controls.
 */
export function StyleBar({ objects, onPick, only, extra, swatchExtra }: StyleBarProps) {
  const controls = controlsFor(objects, only)
  if (controls.length === 0 && !extra) return null
  return (
    <div className="wb-style-bar" role="toolbar" aria-label={t('library:whiteboard.style.bar')}>
      {controls.map((control) => {
        const value = sharedValue(control, objects)
        const label = t(control.labelKey)
        if (control.view === 'swatches') {
          return (
            <Fragment key={control.id}>
              <div className="wb-style-bar__swatches" role="group" aria-label={label}>
                {control.options.map((option) => {
                  const name = t(control.optionLabelKey(option))
                  return (
                    <button
                      key={option}
                      type="button"
                      className={`wb-swatch wb-swatch--${option}`}
                      aria-label={name}
                      title={name}
                      aria-pressed={value === option}
                      onClick={() => onPick(control, option)}
                    />
                  )
                })}
              </div>
              {swatchExtra}
            </Fragment>
          )
        }
        if (control.view === 'toggle') {
          const on = value === 'true'
          return (
            <Button
              key={control.id}
              variant="ghost"
              size="sm"
              className="wb-style-bar__toggle"
              aria-pressed={on}
              onClick={() => onPick(control, on ? 'false' : 'true')}
            >
              {label}
            </Button>
          )
        }
        return (
          <SegmentedControl
            key={control.id}
            label={label}
            size="sm"
            value={value ?? ''}
            options={control.options.map((option) => ({
              value: option,
              label: t(control.optionLabelKey(option)),
              icon: control.optionIcon?.(option)
            }))}
            onChange={(option) => onPick(control, option)}
          />
        )
      })}
      {extra}
    </div>
  )
}
