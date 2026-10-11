import { t } from './i18n'
import { withErrorDetails } from './error-details'
import { Refusal } from './refusal'
import { BRAND } from './brand'

/**
 * What conflicted when accepting a run's changes, as data. The service that
 * merges (`mergeSessionWorkspace`) reads it from Git and raises it; the words
 * come from here, once: the app's message in the interface language, the
 * automation and harness APIs' in English. Branch names and Git's own output
 * are technical detail, kept behind Details and never in the sentence.
 */

/** Which side changed a conflicting file. "copy" is the Nexus copy of the project. */
export type MergeConflictChange = 'both' | 'bothAdded' | 'agentDeleted' | 'copyDeleted'

export interface MergeConflictFile {
  path: string
  change: MergeConflictChange
}

export interface MergeConflict {
  files: MergeConflictFile[]
  /** Branch names and Git's message, for Details. */
  details: string
}

/** How many files a message names before "and N more". */
export const MERGE_CONFLICT_FILES_SHOWN = 10

/**
 * The unmerged entries of `git status --porcelain=v1 -z`, during a merge of
 * the agent's branch ("theirs") into the Nexus copy ("ours").
 */
export function parseUnmergedStatus(porcelainZ: string): MergeConflictFile[] {
  const files: MergeConflictFile[] = []
  for (const entry of porcelainZ.split('\0')) {
    if (entry.length < 4) continue
    const code = entry.slice(0, 2)
    const file = entry.slice(3)
    const change: MergeConflictChange | null =
      code === 'UU'
        ? 'both'
        : code === 'AA'
          ? 'bothAdded'
          : code === 'UD'
            ? 'agentDeleted'
            : code === 'DU'
              ? 'copyDeleted'
              : code === 'AU' || code === 'UA' || code === 'DD'
                ? 'both'
                : null
    if (change) files.push({ path: file, change })
  }
  return files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
}

function listFiles(
  files: MergeConflictFile[],
  describe: (file: MergeConflictFile) => string,
  more: (count: number, list: string) => string
): string {
  const shown = files.slice(0, MERGE_CONFLICT_FILES_SHOWN).map(describe).join(', ')
  const hidden = files.length - MERGE_CONFLICT_FILES_SHOWN
  return hidden > 0 ? more(hidden, shown) : shown
}

/** The app's message: which files, that nothing changed, and the two choices. */
export function mergeConflictMessage(conflict: MergeConflict): string {
  const files = listFiles(
    conflict.files,
    (file) =>
      t('errors:gitWorktree.conflictFile', {
        path: file.path,
        change: t(`errors:gitWorktree.conflictChange.${file.change}`)
      }),
    (count, list) => t('errors:gitWorktree.conflictMore', { count, list })
  )
  return withErrorDetails(
    t('errors:gitWorktree.acceptConflicts', { count: conflict.files.length, files }),
    conflict.details
  )
}

const API_CHANGE: Record<MergeConflictChange, string> = {
  both: 'changed on both sides',
  bothAdded: 'added on both sides',
  agentDeleted: `deleted by the agent, changed in the ${BRAND.name} copy`,
  copyDeleted: `changed by the agent, deleted in the ${BRAND.name} copy`
}

/** The automation and harness APIs' message, in English like the rest of their text. */
export function mergeConflictApiMessage(conflict: MergeConflict): string {
  const count = conflict.files.length
  const files = listFiles(
    conflict.files,
    (file) => `${file.path} (${API_CHANGE[file.change]})`,
    (hidden, list) => `${list} and ${hidden} more`
  )
  return (
    `Accepting stopped: ${count} ${count === 1 ? 'file conflicts' : 'files conflict'} with the ${BRAND.name} copy of the project: ${files}. ` +
    'Nothing was changed. Discard the session, or resolve the conflicts in a separate copy in the app.'
  )
}

/** Raised when accepting a run's changes conflicts. The merge was aborted; nothing changed. */
export class MergeConflictRefusal extends Refusal {
  constructor(readonly conflict: MergeConflict) {
    super(mergeConflictMessage(conflict))
    this.name = 'MergeConflictRefusal'
  }
}

export function isMergeConflictRefusal(error: unknown): error is MergeConflictRefusal {
  return error instanceof MergeConflictRefusal
}
