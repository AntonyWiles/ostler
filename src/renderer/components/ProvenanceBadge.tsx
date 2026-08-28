import React from 'react'
import type { HarnessEmbeddedRuntime, HarnessSessionProvenance } from '@shared/nexus-api'

export interface ProvenanceBadgeProps {
  provenance: HarnessSessionProvenance
  embeddedRuntime?: HarnessEmbeddedRuntime
  className?: string
}

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({
  provenance,
  embeddedRuntime,
  className = ''
}) => {
  const isEmbedded = provenance === 'embedded'

  let tooltip = 'External CLI session connected via loopback HTTP'
  if (isEmbedded) {
    if (embeddedRuntime) {
      const parts = [
        `Nexus-managed opencode ${embeddedRuntime.version} process on port ${embeddedRuntime.processPort}`
      ]
      if (typeof embeddedRuntime.toolCallCount === 'number') {
        parts.push(`Tool calls: ${embeddedRuntime.toolCallCount}`)
      }
      if (embeddedRuntime.maxToolCallsPerMinute) {
        const rateInfo =
          typeof embeddedRuntime.toolCallsInLastMinute === 'number'
            ? `${embeddedRuntime.toolCallsInLastMinute}/${embeddedRuntime.maxToolCallsPerMinute} per minute`
            : `limit ${embeddedRuntime.maxToolCallsPerMinute}/minute`
        parts.push(`Rate: ${rateInfo}`)
      }
      if (typeof embeddedRuntime.turnCount === 'number') {
        parts.push(`Turns: ${embeddedRuntime.turnCount}`)
      }
      if (embeddedRuntime.usage?.totalTokens) {
        parts.push(`Tokens: ${embeddedRuntime.usage.totalTokens.toLocaleString()}`)
      }
      if (embeddedRuntime.stoppedForReview) {
        parts.push('Stopped for review')
      }
      tooltip = parts.join(' · ')
    } else {
      tooltip = 'Nexus-managed embedded agent session'
    }
  }

  const badgeClass = `badge ${isEmbedded ? 'badge-embedded' : 'badge-external'} ${className}`.trim()

  return (
    <span
      className={badgeClass}
      title={tooltip}
      data-provenance={provenance}
      aria-label={`Provenance: ${isEmbedded ? 'Embedded' : 'External'}`}
    >
      {isEmbedded ? 'Embedded' : 'External'}
    </span>
  )
}
