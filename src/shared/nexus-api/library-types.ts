// ─── Project Library Types ──────────────────────────────────────────────────
//
// The Library holds a project's briefs, guides, references, documents, links
// and notes. Nexus's own AI reads it; coding agents do not, except for items
// explicitly attached to their work item. See docs/plans/project-library.md.

export type LibraryItemKind = 'brief' | 'guide' | 'note' | 'document' | 'image' | 'link'

/** Who may read an item: every AI request, only when selected, or never an AI. */
export type LibraryAiAccess = 'always' | 'when-selected' | 'human-only'

export type LibraryAttachedBy = 'human' | 'nexus-ai' | 'automation'

export const DEFAULT_AI_ACCESS: Record<LibraryItemKind, LibraryAiAccess> = {
  brief: 'always',
  guide: 'always',
  image: 'when-selected',
  document: 'when-selected',
  link: 'when-selected',
  note: 'human-only'
}

/** Text budget for the full sections of one AI request's library context. */
export const LIBRARY_CONTEXT_BUDGET_CHARS = 20000
/** Images from 'always' items included in one request. */
export const LIBRARY_MAX_ALWAYS_IMAGES = 4
/** Images of any access level included in one request. */
export const LIBRARY_MAX_IMAGES_PER_REQUEST = 8
/** Library items attached for one work item's agent. */
export const LIBRARY_MAX_TASK_ATTACHMENTS = 6
export const LIBRARY_MAX_FILE_BYTES = 25 * 1024 * 1024
export const LIBRARY_MAX_EXTRACTED_CHARS = 120000
/** Long edge of the vision copy, the only file ever sent to an AI provider. */
export const LIBRARY_VISION_MAX_EDGE = 1568

export interface LibraryFileInfo {
  fileName: string
  mimeType: string
  sizeBytes: number
  sha256: string
  width?: number
  height?: number
  pageCount?: number
  extractedChars?: number
  hasThumbnail: boolean
  hasVisionCopy: boolean
}

export interface LibraryItem {
  id: string
  projectId: string
  kind: LibraryItemKind
  title: string
  /** The one line "what should Nexus AI take from this". */
  summary: string
  /** Markdown for brief, guide and note; the caption or notes for image and link. */
  body: string
  /** Links only. */
  url: string | null
  file: LibraryFileInfo | null
  aiAccess: LibraryAiAccess
  isPrimaryBrief: boolean
  tags: string[]
  revision: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
}

export interface CreateLibraryItemInput {
  /** Files arrive through import, so only these kinds are created directly. */
  kind: 'brief' | 'guide' | 'note' | 'link'
  title: string
  summary?: string
  body?: string
  url?: string
  aiAccess?: LibraryAiAccess
  tags?: string[]
  isPrimaryBrief?: boolean
}

export interface UpdateLibraryItemInput {
  title?: string
  summary?: string
  body?: string
  url?: string
  aiAccess?: LibraryAiAccess
  tags?: string[]
}

export interface ImportLibraryFileInput {
  fileName: string
  mimeType: string
  bytes: Uint8Array
}

export interface ImportLibraryResult {
  item: LibraryItem
  /** Set when the project already held this exact file; `item` is that existing item. */
  duplicateOf?: string
}

export interface LibraryQuery {
  kind?: LibraryItemKind
  tag?: string
  access?: LibraryAiAccess
  includeArchived?: boolean
  search?: string
}

export interface LibraryRevision {
  itemId: string
  revision: number
  title: string
  summary: string
  body: string
  createdAt: string
}

export interface WorkItemSource {
  item: LibraryItem
  revisionAtLink: number
  currentRevision: number
  changedSince: boolean
}

export interface WorkItemAttachment {
  item: LibraryItem
  attachedBy: LibraryAttachedBy
  revisionAtAttach: number
  currentRevision: number
  changedSince: boolean
  attachedAt: string
}

/** A work item an item is a source of, seen from the item. */
export interface LibraryItemSourceLink {
  workItemId: string
  workItemTitle: string
  revisionAtLink: number
  currentRevision: number
  changedSince: boolean
  linkedAt: string
}

/** A work item an item is attached to, seen from the item. */
export interface LibraryItemAttachmentLink {
  workItemId: string
  workItemTitle: string
  /** The plan task code ("B4.1"); empty for items not from an agent plan. */
  workItemCode: string
  attachedBy: LibraryAttachedBy
  revisionAtAttach: number
  currentRevision: number
  changedSince: boolean
  attachedAt: string
}

/** A library item, at the revision Nexus AI read, that fed one AI draft. */
export interface AIDraftSource {
  libraryItemId: string
  revision: number
  title: string
}

/** What a library context contains, without its content. Safe to send to the renderer. */
export interface LibraryAiContextSummary {
  included: { id: string; title: string; revision: number; chars: number }[]
  listed: { id: string; kind: LibraryItemKind; title: string; summary: string }[]
  totalChars: number
  budgetChars: number
  imageCount: number
  maxImages: number
  overBudget: boolean
  imagesDropped: number
}

/**
 * The full context for one Nexus AI request. Main process only: it carries
 * image data and must never cross IPC.
 */
export interface LibraryAiContext extends LibraryAiContextSummary {
  markdown: string
  images: { itemId: string; title: string; mimeType: string; base64: string }[]
}
