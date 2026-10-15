import { useEffect, useMemo, useRef } from 'react'
import {
  diffLines,
  findDiffFile,
  linesInRange,
  parseUnifiedDiff,
  type DiffLine,
  type ParsedDiff
} from '@shared/diff/unified-diff'
import { cx } from '../ui/cx'
import './DiffPatch.css'

/** The kind of one line in a unified diff, for its colour. */
export function diffLineKind(line: string): 'add' | 'remove' | 'hunk' | 'file' | 'context' {
  if (line.startsWith('+++') || line.startsWith('---')) return 'file'
  if (line.startsWith('diff --git') || line.startsWith('index ')) return 'file'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'remove'
  return 'context'
}

function lineClass(line: DiffLine): string {
  switch (line.kind) {
    case 'add':
    case 'remove':
    case 'hunk':
    case 'context':
      return line.kind
    case 'no-newline':
      return 'meta'
    case 'meta':
      return 'file'
  }
}

/** Lines of a file to scroll to and highlight: a path and its first and last line. */
export interface DiffHighlight {
  path: string
  startLine: number
  endLine: number
}

/**
 * The patch lines a highlight covers, by index; empty when the shown diff
 * does not hold those lines (the file did not change there, or the patch was
 * cut short before them).
 */
export function highlightedIndexes(parsed: ParsedDiff, highlight: DiffHighlight): Set<number> {
  const file = findDiffFile(parsed, highlight.path)
  if (!file) return new Set()
  return new Set(
    linesInRange(file, highlight.startLine, highlight.endLine).map((line) => line.index)
  )
}

/**
 * A unified diff, read-only: added lines on the success subtle colour,
 * removed lines on the danger subtle colour, with each line's old and new
 * line number (N9.1). A highlight scrolls to its lines and marks them.
 * Session review and a commit's file diff share it.
 */
export function DiffPatch({
  patch,
  className,
  highlight
}: {
  patch: string
  className?: string
  highlight?: DiffHighlight | null
}) {
  const parsed = useMemo(() => parseUnifiedDiff(patch), [patch])
  const lines = useMemo(() => diffLines(parsed), [parsed])
  const marked = useMemo(
    () => (highlight ? highlightedIndexes(parsed, highlight) : new Set<number>()),
    [parsed, highlight]
  )
  const firstMarked = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    firstMarked.current?.scrollIntoView?.({ block: 'center' })
  }, [marked])

  const first = marked.size > 0 ? Math.min(...marked) : -1
  return (
    <pre className={cx('diff-patch', className)}>
      {lines.map((line) => (
        <div
          key={line.index}
          ref={line.index === first ? firstMarked : undefined}
          data-diff-line={line.index}
          className={cx(
            'diff-patch__line',
            `diff-patch__line--${lineClass(line)}`,
            marked.has(line.index) && 'diff-patch__line--highlight'
          )}
        >
          <span className="diff-patch__number" aria-hidden="true">
            {line.oldLine ?? ''}
          </span>
          <span className="diff-patch__number" aria-hidden="true">
            {line.newLine ?? ''}
          </span>
          <span className="diff-patch__text">{line.text.length > 0 ? line.text : ' '}</span>
        </div>
      ))}
    </pre>
  )
}

/** "+12 -3", toned. */
export function DiffStat({ insertions, deletions }: { insertions: number; deletions: number }) {
  return (
    <span className="diff-stat">
      <span className="diff-stat__add">+{insertions}</span>{' '}
      <span className="diff-stat__remove">-{deletions}</span>
    </span>
  )
}
