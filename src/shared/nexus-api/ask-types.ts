import type { SearchEntityType } from './search-types'

// ─── Ask Nexus (N8.3a) ──────────────────────────────────────────────────────

/** What a source is: a record Nexus's search found, or a passage of a project file. */
export type AskSourceType = SearchEntityType | 'file'

/** One numbered source an answer may cite as [n]. */
export interface AskSource {
  /** 1-based; the number the answer cites. */
  number: number
  type: AskSourceType
  projectId: string
  /** The record's id; for a file, its path. */
  id: string
  /** The record's title; for a comment, its task's title; for a file, its path. */
  title: string
  /** The task a task or comment opens in. */
  workItemId: string | null
  /** Files only: the path inside the project's folder, and the passage's lines (1-based). */
  path?: string
  startLine?: number
  endLine?: number
}

export interface AskNexusOptions {
  /** Also search the text files in each enabled project's linked folder. */
  searchFiles: boolean
}

export interface AskNexusAnswer {
  askId: string
  /** Markdown, citing sources as [n]; citations to numbers with no source are removed. */
  answer: string
  sources: AskSource[]
  /** Some sources were shortened, or left out, to keep the request small. */
  sourcesCut: boolean
  /** A project's file search stopped at its file or time limit. */
  filesCutShort: boolean
}

/** Where an ask has got to, for the panel's progress line. */
export type AskNexusStage = 'queries' | 'searching' | 'files' | 'writing'

export interface AskNexusProgress {
  askId: string
  stage: AskNexusStage
  /** How many projects are being searched. */
  projectCount: number
}
