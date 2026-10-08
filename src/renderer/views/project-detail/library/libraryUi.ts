import type { LibraryAiAccess, LibraryItem, LibraryItemKind } from '@shared/nexus-api'
import type { BadgeTone } from '../../../ui'

/** Left-rail sections. 'image' is shown to people as References. */
export type LibrarySection = 'all' | LibraryItemKind

export const LIBRARY_SECTIONS: { id: LibrarySection; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'brief', label: 'Design briefs' },
  { id: 'guide', label: 'Guides' },
  { id: 'image', label: 'References' },
  { id: 'document', label: 'Documents' },
  { id: 'link', label: 'Links' },
  { id: 'note', label: 'Notes' }
]

export const KIND_LABEL: Record<LibraryItemKind, string> = {
  brief: 'Design brief',
  guide: 'Guide',
  image: 'Reference',
  document: 'Document',
  link: 'Link',
  note: 'Note'
}

export const ACCESS_OPTIONS: { id: LibraryAiAccess; label: string }[] = [
  { id: 'always', label: 'Always' },
  { id: 'when-selected', label: 'When selected' },
  { id: 'human-only', label: 'Human only' }
]

export const ACCESS_LABEL: Record<LibraryAiAccess, string> = {
  always: 'Always',
  'when-selected': 'When selected',
  'human-only': 'Human only'
}

export const ACCESS_TONE: Record<LibraryAiAccess, BadgeTone> = {
  always: 'info',
  'when-selected': 'neutral',
  'human-only': 'warning'
}

/** Briefs, guides and notes are written in Nexus; everything else is captured. */
export function isWrittenKind(kind: LibraryItemKind): kind is 'brief' | 'guide' | 'note' {
  return kind === 'brief' || kind === 'guide' || kind === 'note'
}

/**
 * The URL the main process serves an item's stored bytes on. Ids only; the
 * revision busts the cache after a re-import or restore.
 */
export function libraryFileUrl(item: LibraryItem, which: 'file' | 'thumb'): string {
  return `nexus-library://${encodeURIComponent(item.projectId)}/${encodeURIComponent(item.id)}/${which}?r=${item.revision}`
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const seconds = Math.round((Date.now() - then) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Date(iso).toLocaleDateString()
}

export function parseTags(text: string): string[] {
  const seen = new Set<string>()
  for (const raw of text.split(',')) {
    const tag = raw.trim()
    if (tag) seen.add(tag)
  }
  return [...seen]
}

/** A bare http(s) URL, as pasted from a browser's address bar. */
export function bareHttpUrl(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

export async function filesToImportInput(
  files: File[]
): Promise<{ fileName: string; mimeType: string; bytes: Uint8Array }[]> {
  return Promise.all(
    files.map(async (file, index) => ({
      fileName: file.name || `pasted-${Date.now()}-${index}.${extensionFor(file.type)}`,
      mimeType: file.type || 'application/octet-stream',
      bytes: new Uint8Array(await file.arrayBuffer())
    }))
  )
}

function extensionFor(mimeType: string): string {
  const sub = mimeType.split('/')[1] ?? 'bin'
  if (sub === 'jpeg') return 'jpg'
  if (sub === 'svg+xml') return 'svg'
  return sub.replace(/[^a-z0-9]/gi, '') || 'bin'
}
