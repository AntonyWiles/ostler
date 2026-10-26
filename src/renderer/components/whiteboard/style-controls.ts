import {
  TEXT_ALIGNS,
  TEXT_SIZE_UNITS,
  WHITEBOARD_COLOURS,
  WHITEBOARD_TEXT_SIZES,
  type WhiteboardObjectInput
} from '@shared/whiteboard/model'
import { autoTextHeight, type MeasureText } from '@shared/whiteboard/text-layout'

/**
 * The style bar's controls (plan `docs/plans/whiteboards/`, prompt 06). Each
 * entry says which objects it applies to (by what their `data` holds), how to
 * read its value and how to write a new one. The bar shows an entry only when
 * it applies to every selected object. Later prompts add fill, stroke, dashes,
 * arrow heads and route by adding entries here.
 */
export interface StyleControl {
  id: string
  /** Swatches for colours; a segmented control for everything else. */
  view: 'swatches' | 'segmented'
  /** Names the control group. */
  labelKey: string
  options: readonly string[]
  optionLabelKey(option: string): string
  applies(object: WhiteboardObjectInput): boolean
  read(object: WhiteboardObjectInput): string
  /** A copy with the value set; `measure` re-wraps text whose height follows its words. */
  write(object: WhiteboardObjectInput, value: string, measure: MeasureText): WhiteboardObjectInput
}

/** A text object grows to its words: its height after its size, width or words change. */
export function fitTextHeight(
  object: WhiteboardObjectInput,
  measure: MeasureText
): WhiteboardObjectInput {
  if (object.kind !== 'text') return object
  const height = autoTextHeight(
    object.text,
    object.width,
    TEXT_SIZE_UNITS[object.data.textSize],
    measure
  )
  return height === object.height ? object : { ...object, height }
}

function dataField(object: WhiteboardObjectInput, field: string): unknown {
  return (object.data as Record<string, unknown>)[field]
}

export const STYLE_CONTROLS: readonly StyleControl[] = [
  {
    id: 'colour',
    view: 'swatches',
    labelKey: 'library:whiteboard.style.colour',
    options: WHITEBOARD_COLOURS,
    optionLabelKey: (option) => `library:whiteboard.colours.${option}`,
    applies: () => true,
    read: (object) => object.colour,
    write: (object, value) =>
      ({ ...object, colour: value as WhiteboardObjectInput['colour'] }) as WhiteboardObjectInput
  },
  {
    id: 'textSize',
    view: 'segmented',
    labelKey: 'library:whiteboard.style.textSize',
    options: WHITEBOARD_TEXT_SIZES,
    optionLabelKey: (option) => `library:whiteboard.textSizes.${option}`,
    applies: (object) => typeof dataField(object, 'textSize') === 'string',
    read: (object) => String(dataField(object, 'textSize')),
    write: (object, value, measure) =>
      fitTextHeight(
        { ...object, data: { ...object.data, textSize: value } } as WhiteboardObjectInput,
        measure
      )
  },
  {
    id: 'align',
    view: 'segmented',
    labelKey: 'library:whiteboard.style.align',
    options: TEXT_ALIGNS,
    optionLabelKey: (option) => `library:whiteboard.aligns.${option}`,
    applies: (object) => object.kind === 'text',
    read: (object) => String(dataField(object, 'align')),
    write: (object, value) =>
      ({ ...object, data: { ...object.data, align: value } }) as WhiteboardObjectInput
  }
]

/** The controls that apply to every one of `objects` (none for an empty list). */
export function controlsFor(objects: readonly WhiteboardObjectInput[]): StyleControl[] {
  if (objects.length === 0) return []
  return STYLE_CONTROLS.filter((control) => objects.every((object) => control.applies(object)))
}

/** The value every object shares, or null when they differ. */
export function sharedValue(
  control: StyleControl,
  objects: readonly WhiteboardObjectInput[]
): string | null {
  const values = new Set(objects.map((object) => control.read(object)))
  return values.size === 1 ? [...values][0] : null
}
