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

/**
 * A unified diff, read-only: added lines on the success subtle colour,
 * removed lines on the danger subtle colour. Session review and a commit's
 * file diff share it.
 */
export function DiffPatch({ patch, className }: { patch: string; className?: string }) {
  return (
    <pre className={cx('diff-patch', className)}>
      {patch.split('\n').map((line, index) => (
        <div key={index} className={`diff-patch__line diff-patch__line--${diffLineKind(line)}`}>
          {line.length > 0 ? line : ' '}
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
