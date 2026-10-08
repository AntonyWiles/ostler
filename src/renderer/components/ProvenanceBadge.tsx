import React from 'react'
import { Badge } from '../ui'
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

  let tooltip = 'Connected agent, linked through the Agent API'
  if (isEmbedded) {
    if (embeddedRuntime) {
      const parts = [
        `Built-in agent (version ${embeddedRuntime.version}, port ${embeddedRuntime.processPort})`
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
      tooltip = 'Built-in agent'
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

  if (noResponse) {
    return (
      <Badge
        tone="danger"
        className={className || undefined}
        title={`${tooltip} · The AI never responded: no assistant output and no tool calls. Nothing ran.`}
        data-provenance={provenance}
        aria-label="Built-in agent: the AI never responded"
      >
        AI never responded
      </Badge>
    )
  }

  const stalled = isEmbedded && Boolean(embeddedRuntime?.stall)
  return (
    <Badge
      tone={stalled ? 'warning' : isEmbedded ? 'info' : 'neutral'}
      className={className || undefined}
      title={tooltip}
      data-provenance={provenance}
      aria-label={isEmbedded ? 'Built-in agent' : 'Connected agent'}
    >
      {isEmbedded ? (stalled ? 'Built-in · stalled' : 'Built-in') : 'Connected'}
    </Badge>
  )
}
