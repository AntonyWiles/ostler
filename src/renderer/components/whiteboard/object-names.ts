import { t } from '@shared/i18n'
import type { ItemLinkInfo } from '@shared/ostler-api'
import { objectLinkTarget, type WhiteboardObjectInput } from '@shared/whiteboard/model'
import { itemKindLabel } from '../../ui/ItemLinkChip'

/** D14: a spoken name holds at most this many characters of an object's own text. */
export const NAME_TEXT_LIMIT = 80

/** Text as one line, whitespace collapsed, cut to NAME_TEXT_LIMIT characters. */
function spoken(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(line)
  return chars.length > NAME_TEXT_LIMIT
    ? `${chars.slice(0, NAME_TEXT_LIMIT).join('').trimEnd()}…`
    : line
}

/** The first line of an object's text, as a connector names its ends; '' when it has none. */
function firstLine(text: string): string {
  const line = text.split('\n').find((part) => part.trim() !== '') ?? ''
  return spoken(line)
}

function cardTitle(
  object: WhiteboardObjectInput,
  links: ReadonlyMap<string, ItemLinkInfo> | undefined
): string {
  const target = objectLinkTarget(object)
  const info = object.link === null ? undefined : links?.get(object.link)
  if (info && !info.exists) return t('common:itemLinks.deletedItem')
  if (info?.title) return spoken(info.title)
  return target ? itemKindLabel(target.kind) : ''
}

/** The name of an object on its own, without ", in a group". */
function ownName(
  object: WhiteboardObjectInput,
  byId: ReadonlyMap<string, WhiteboardObjectInput>,
  links: ReadonlyMap<string, ItemLinkInfo> | undefined,
  pictures: ReadonlyMap<string, string> | undefined,
  depth: number
): string {
  const text = spoken(object.text)
  switch (object.kind) {
    case 'note':
      return text
        ? t('library:whiteboard.names.note', { text })
        : t('library:whiteboard.names.noteEmpty')
    case 'text':
      return text
        ? t('library:whiteboard.names.text', { text })
        : t('library:whiteboard.names.textEmpty')
    case 'shape': {
      const shape = t(`library:whiteboard.shapes.${object.data.shape}`)
      return text ? t('library:whiteboard.names.shape', { shape, text }) : shape
    }
    case 'connector': {
      const end = (objectId: string | null) => {
        const target = objectId === null ? undefined : byId.get(objectId)
        if (!target || target.id === object.id) return t('library:whiteboard.names.aPoint')
        const line = firstLine(target.text)
        if (line) return line
        // An end stuck to another connector is named as a point: no names within names.
        return depth > 0 || target.kind === 'connector'
          ? t('library:whiteboard.names.aPoint')
          : ownName(target, byId, links, pictures, depth + 1)
      }
      const { from, to, startHead, endHead } = object.data
      const key = startHead === 'arrow' || endHead === 'arrow' ? 'arrow' : 'line'
      return t(`library:whiteboard.names.${key}`, {
        from: end(from.objectId),
        to: end(to.objectId)
      })
    }
    case 'pen':
      return object.data.marker
        ? t('library:whiteboard.names.markerDrawing')
        : t('library:whiteboard.names.drawing')
    case 'image': {
      const title = object.data.imageItemId && pictures?.get(object.data.imageItemId)
      return title
        ? t('library:whiteboard.names.pictureTitled', { title: spoken(title) })
        : t('library:whiteboard.names.picture')
    }
    case 'card':
      return t('library:whiteboard.names.card', { title: cardTitle(object, links) })
    case 'frame':
      return text
        ? t('library:whiteboard.names.frame', { title: text })
        : t('library:whiteboard.names.frameEmpty')
    case 'mindmap':
      return text
        ? t('library:whiteboard.names.idea', { text })
        : t('library:whiteboard.names.ideaEmpty')
  }
}

/**
 * The spoken name of an object on a whiteboard (plan `docs/plans/whiteboards/`,
 * prompt 05, D14): its kind and its words, such as "Note: Buy milk" or "Arrow
 * from Start to End", with ", in a group" when it is grouped. Long text is cut
 * to its first 80 characters. `byId` names a connector's ends; `links` gives a
 * card its item's title; `pictures` gives a picture its Library title
 * ("Picture: Site photo"), by image item id (prompt 11).
 */
export function objectName(
  object: WhiteboardObjectInput,
  byId: ReadonlyMap<string, WhiteboardObjectInput>,
  links?: ReadonlyMap<string, ItemLinkInfo>,
  pictures?: ReadonlyMap<string, string>
): string {
  const name = ownName(object, byId, links, pictures, 0)
  return object.groupId === null ? name : t('library:whiteboard.names.inGroup', { name })
}
