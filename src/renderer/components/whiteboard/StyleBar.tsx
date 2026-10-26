import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { t } from '@shared/i18n'
import type { Rect } from '@shared/whiteboard/geometry'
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
  /** What the bar must not cover, in screen pixels from the board's top left: the selection. */
  avoid?: Rect | null
  /** The board's height in screen pixels; 0 before it is laid out. */
  boardHeight?: number
}

/** The bar's distance from the board's edge, in screen pixels (`--space-200`). */
export const STYLE_BAR_INSET = 8

/**
 * Where the style bar goes: along the top of the board, unless it would cover
 * `avoid` there and the bottom has the room; when neither has, the side with
 * more room.
 */
export function styleBarPlacement(
  avoid: Rect | null,
  boardHeight: number,
  barHeight: number
): 'top' | 'bottom' {
  if (!avoid || boardHeight <= 0) return 'top'
  const need = barHeight + 2 * STYLE_BAR_INSET
  const above = avoid.y
  const below = boardHeight - (avoid.y + avoid.height)
  if (above >= need) return 'top'
  if (below >= need) return 'bottom'
  return below > above ? 'bottom' : 'top'
}

/**
 * The style bar along the top of the board (plan `docs/plans/whiteboards/`,
 * prompt 06): only the controls that apply to every selected object, from
 * `STYLE_CONTROLS`. Swatches are buttons with their colour's name and
 * `aria-pressed`, an on/off setting is one `aria-pressed` button, and the
 * rest are segmented controls. It wraps rather than hide a control, and moves
 * to the bottom of the board when it would cover the selection at the top.
 */
export function StyleBar({
  objects,
  onPick,
  only,
  extra,
  swatchExtra,
  avoid = null,
  boardHeight = 0
}: StyleBarProps) {
  const controls = controlsFor(objects, only)
  const [barHeight, setBarHeight] = useState(0)
  // The bar's own height, kept as it wraps; jsdom has no ResizeObserver.
  const barRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const measure = () => setBarHeight(node.offsetHeight)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  if (controls.length === 0 && !extra) return null
  const placement = styleBarPlacement(avoid, boardHeight, barHeight)
  return (
    <div
      ref={barRef}
      className={`wb-style-bar wb-style-bar--${placement}`}
      role="toolbar"
      aria-label={t('library:whiteboard.style.bar')}
    >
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
