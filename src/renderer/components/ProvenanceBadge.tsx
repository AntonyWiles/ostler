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
      if (embeddedRuntime.stall) {
        const since = new Date(embeddedRuntime.stall.since).toLocaleTimeString()
        parts.push(`Stalled since ${since}: ${embeddedRuntime.stall.reason}`)
      }
      if (embeddedRuntime.stallAborts) {
        parts.push(`Stuck calls aborted: ${embeddedRuntime.stallAborts}`)
      }
      tooltip = parts.join(' · ')
    } else {
      tooltip = 'Nexus-managed embedded agent session'
    }
  }

  // Whether the AI behind this session ever answered is the first thing worth
  // knowing about an embedded session, and it is not visible anywhere else:
  // Nexus starting opencode successfully says nothing about the model.
  const noResponse =
    isEmbedded &&
    embeddedRuntime !== undefined &&
    embeddedRuntime.modelResponded === false &&
    (embeddedRuntime.stopReason === 'no-response' || embeddedRuntime.stopReason === 'error')

  const badgeClass =
    `badge ${isEmbedded ? 'badge-embedded' : 'badge-external'} ${noResponse ? 'badge-no-response' : ''} ${className}`.trim()

  if (noResponse) {
    return (
      <span
        className={badgeClass}
        title={`${tooltip} · The AI never responded: no assistant output and no tool calls. Nothing ran.`}
        data-provenance={provenance}
        aria-label="Provenance: Embedded, AI never responded"
      >
        AI never responded
      </span>
    )
  }

  return (
    <span
      className={badgeClass}
      title={tooltip}
      data-provenance={provenance}
      aria-label={`Provenance: ${isEmbedded ? 'Embedded' : 'External'}`}
    >
      {isEmbedded ? (embeddedRuntime?.stall ? 'Embedded · stalled' : 'Embedded') : 'External'}
    </span>
  )
}
