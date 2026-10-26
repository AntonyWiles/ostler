import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import { t } from '@shared/i18n'
import { FRAME_TITLE_BAND, boardToScreen, type Viewport } from '@shared/whiteboard/geometry'
import { TEXT_SIZE_UNITS, type WhiteboardObjectInput } from '@shared/whiteboard/model'
import { LINE_HEIGHT_RATIO, NOTE_PADDING, SHAPE_PADDING } from '@shared/whiteboard/text-layout'

/** The kinds whose words are edited in place. */
const EDITABLE_KINDS = new Set(['note', 'text', 'shape', 'frame', 'mindmap'])

/** True when the object's words can be edited in a text box over the board. */
export function isTextEditable(object: WhiteboardObjectInput): boolean {
  return EDITABLE_KINDS.has(object.kind)
}

/** Font size and inner padding in board units, as the scene draws the object's words. */
function textMetrics(object: WhiteboardObjectInput): { fontSize: number; padding: number } {
  switch (object.kind) {
    case 'note':
      return { fontSize: TEXT_SIZE_UNITS[object.data.textSize], padding: NOTE_PADDING }
    case 'shape':
    case 'mindmap':
      return { fontSize: TEXT_SIZE_UNITS[object.data.textSize], padding: SHAPE_PADDING }
    case 'text':
      return { fontSize: TEXT_SIZE_UNITS[object.data.textSize], padding: 0 }
    default:
      return { fontSize: TEXT_SIZE_UNITS.small, padding: 8 }
  }
}

export interface TextEditorProps {
  object: WhiteboardObjectInput
  viewport: Viewport
  onText(text: string): void
  /** Escape, Ctrl+Enter or leaving the box. */
  onDone(how: 'key' | 'blur'): void
}

/**
 * The text box laid over an object while its words are edited (plan
 * `docs/plans/whiteboards/`, prompt 06): exactly over the object in screen
 * coordinates, its font and padding scaled by the zoom. A frame's box covers
 * its title band. Enter is a new line; Escape and Ctrl+Enter finish.
 */
export function TextEditor({ object, viewport, onText, onDone }: TextEditorProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const done = useRef(false)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    node.focus()
    node.setSelectionRange(node.value.length, node.value.length)
  }, [object.id])

  const { zoom } = viewport
  const { fontSize, padding } = textMetrics(object)
  const at = boardToScreen(viewport, { x: object.x, y: object.y })
  const height = object.kind === 'frame' ? FRAME_TITLE_BAND : object.height
  const style: CSSProperties = {
    left: at.x,
    top: at.y,
    width: object.width * zoom,
    height: height * zoom,
    padding: padding * zoom,
    fontSize: fontSize * zoom,
    lineHeight: LINE_HEIGHT_RATIO,
    textAlign:
      object.kind === 'text'
        ? object.data.align === 'middle'
          ? 'center'
          : object.data.align === 'end'
            ? 'right'
            : 'left'
        : object.kind === 'shape'
          ? 'center'
          : 'left'
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const finish =
      event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))
    if (!finish) return
    event.preventDefault()
    event.stopPropagation()
    done.current = true
    onDone('key')
  }

  return (
    <textarea
      ref={ref}
      className={`wb-text-editor wb-text-editor--${object.kind}`}
      style={style}
      aria-label={t(`library:whiteboard.textBox.${object.kind}`)}
      value={object.text}
      spellCheck
      onChange={(event) => onText(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => {
        if (!done.current) onDone('blur')
      }}
    />
  )
}
