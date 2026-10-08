import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { InlineAlert } from '../ui'
import { Icon, Sparkles } from '../ui/icons'
import './AiByline.css'

/**
 * "Suggested by Nexus AI · model · 3 minutes ago": the one line every AI
 * dialog shows, so a human always knows what wrote the draft and when.
 */
export function AiByline({
  model,
  at,
  verb = 'Suggested'
}: {
  model?: string
  /** When it was generated: a timestamp or an ISO string. */
  at?: number | string
  verb?: string
}) {
  const date = at === undefined ? null : new Date(at)
  return (
    <p className="ai-byline">
      <Icon icon={Sparkles} />
      <span>
        {verb} by {BRAND.aiName}
        {model ? ` · ${model}` : ''}
        {date && !Number.isNaN(date.getTime()) && (
          <>
            {' · '}
            <time dateTime={date.toISOString()} title={date.toLocaleString()}>
              {formatDistanceToNow(date, { addSuffix: true })}
            </time>
          </>
        )}
      </span>
    </p>
  )
}

/**
 * An AI draft's warnings (including "Images were sent as descriptions") and,
 * optionally, its assumptions, in one warning alert. Nothing when empty.
 */
export function AiWarnings({
  warnings,
  assumptions = []
}: {
  warnings: string[]
  assumptions?: string[]
}) {
  if (warnings.length === 0 && assumptions.length === 0) return null
  return (
    <InlineAlert
      tone={warnings.length > 0 ? 'warning' : 'info'}
      title={warnings.length > 0 ? 'Check before you accept' : 'Assumptions'}
    >
      <ul className="ai-warnings">
        {warnings.map((warning) => (
          <li key={`warning-${warning}`}>{warning}</li>
        ))}
        {assumptions.map((assumption) => (
          <li key={`assumption-${assumption}`}>Assumed: {assumption}</li>
        ))}
      </ul>
    </InlineAlert>
  )
}
