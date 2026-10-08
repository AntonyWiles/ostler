import React, { useEffect, useRef, useState } from 'react'
import type { HarnessSession, SessionTranscriptEntry } from '@shared/nexus-api'
import { ProvenanceBadge } from '../../components/ProvenanceBadge'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useStickToBottom } from '../../hooks/useStickToBottom'

export interface LiveTranscriptModalProps {
  projectId: string
  session: HarnessSession
  onClose: () => void
  /**
   * Every session the reader could switch to. Supplied when the transcript is
   * opened from a surface that watches all running agents (the Planning
   * toolbar), so following a second agent does not mean closing and hunting
   * for it again.
   */
  sessions?: HarnessSession[]
  onSelectSession?: (sessionId: string) => void
}

export const LiveTranscriptModal: React.FC<LiveTranscriptModalProps> = ({
  projectId,
  session,
  onClose,
  sessions,
  onSelectSession
}) => {
  const [entries, setEntries] = useState<SessionTranscriptEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filterRole, setFilterRole] = useState<'all' | 'user' | 'assistant' | 'tool' | 'system'>(
    'all'
  )
  const [liveStreaming, setLiveStreaming] = useState(session.status !== 'done')

  // The checkbox mirrors whether the feed is following: scrolling up unticks
  // it, scrolling back to the bottom re-ticks it, and ticking it jumps there.
  const {
    ref: feedRef,
    onScroll: onFeedScroll,
    stuck: autoScroll,
    setStuck: setAutoScroll,
    scrollToBottom: followFeed
  } = useStickToBottom<HTMLDivElement>(entries)
  // This refetches the whole transcript every 1.5s while an agent is running.
  // Without these, a fetch slower than the interval had the next one stacked on
  // it, and a reply for a session the reader had already switched away from
  // could still overwrite what they were looking at.
  const fetchInFlight = useRef(false)
  const shownSessionId = useRef(session.id)
  shownSessionId.current = session.id

  const fetchTranscript = async () => {
    if (fetchInFlight.current) return
    fetchInFlight.current = true
    const requestedSessionId = session.id
    try {
      const res = await window.nexusAPI.getHarnessSessionTranscript(projectId, session.id)
      if (requestedSessionId !== shownSessionId.current) return
      if (res.ok) {
        setEntries(res.value)
        setError(null)
      } else {
        setError(res.error)
      }
    } catch (err) {
      if (requestedSessionId !== shownSessionId.current) return
      setError(err instanceof Error ? err.message : "Couldn't load the transcript. Try again.")
    } finally {
      fetchInFlight.current = false
      if (requestedSessionId === shownSessionId.current) setLoading(false)
    }
  }

  useEffect(() => {
    setEntries([])
    setLoading(true)
    setError(null)
    // A different session is a fresh feed; follow it from the start.
    setAutoScroll(true)
    setLiveStreaming(session.status !== 'done')
    void fetchTranscript()
  }, [projectId, session.id])

  useEffect(() => {
    if (!liveStreaming || session.status === 'done') return
    const interval = setInterval(() => {
      void fetchTranscript()
    }, 1500)
    return () => clearInterval(interval)
  }, [projectId, session.id, liveStreaming, session.status])

  const filteredEntries = entries.filter((entry) => {
    if (filterRole === 'all') return true
    return entry.role === filterRole
  })

  const isEmbedded = session.provenance === 'embedded'
  const runtime = session.embeddedRuntime

  return (
    <ModalBackdrop className="nexus-project-detail-modal-backdrop" onClose={onClose}>
      <div
        className="nexus-project-detail-modal"
        style={{
          width: 'min(900px, 94vw)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden'
        }}
      >
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-color, #333)',
            background: 'var(--bg-secondary, #252526)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h2 id="live-transcript-title" style={{ margin: 0, fontSize: '1.1rem' }}>
              {isEmbedded ? 'Live agent transcript' : 'Agent transcript'}
            </h2>
            <ProvenanceBadge
              provenance={session.provenance ?? 'external'}
              embeddedRuntime={runtime}
            />
            {session.status !== 'done' && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '0.75rem',
                  color: '#10b981',
                  background: 'rgba(16, 185, 129, 0.15)',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: 600
                }}
              >
                <span className="status-dot status-dot-active" />
                Live
              </span>
            )}
            {sessions && sessions.length > 1 && onSelectSession ? (
              <select
                aria-label="Agent run"
                value={session.id}
                onChange={(event) => onSelectSession(event.target.value)}
                style={{ fontSize: '0.78rem', maxWidth: '260px' }}
              >
                {sessions.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title}
                    {candidate.blocked ? ' (waiting on you)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #a0a0a0)' }}>
                {session.title}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close transcript modal"
            style={{ fontSize: '1.2rem', lineHeight: 1, padding: '4px 8px' }}
          >
            ×
          </button>
        </header>

        {runtime && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              padding: '8px 20px',
              background: 'rgba(15, 23, 42, 0.45)',
              borderBottom: '1px solid var(--border-color, #333)',
              fontSize: '0.78rem',
              color: 'var(--text-secondary, #a0a0a0)',
              flexWrap: 'wrap'
            }}
          >
            <span>
              Port: <strong>{runtime.processPort}</strong>
            </span>
            <span>
              Tool Calls: <strong>{runtime.toolCallCount ?? 0}</strong>
            </span>
            {runtime.maxToolCallsPerMinute && (
              <span>
                Rate:{' '}
                <strong>
                  {runtime.toolCallsInLastMinute ?? 0} / {runtime.maxToolCallsPerMinute} per minute
                </strong>
              </span>
            )}
            <span>
              Turns: <strong>{runtime.turnCount ?? 0}</strong>
            </span>
            {runtime.usage?.totalTokens && (
              <span>
                Tokens: <strong>{runtime.usage.totalTokens.toLocaleString()}</strong>
              </span>
            )}
            {runtime.stoppedForReview && (
              <span style={{ color: '#f59e0b', fontWeight: 600 }}>Stopped for review</span>
            )}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 20px',
            borderBottom: '1px solid var(--border-color, #333)',
            background: 'var(--bg-secondary, #1f2937)',
            fontSize: '0.8rem',
            gap: '10px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>Filter:</span>
            {(['all', 'user', 'assistant', 'tool', 'system'] as const).map((role) => (
              <button
                key={role}
                type="button"
                className={filterRole === role ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                style={{ fontSize: '0.72rem', padding: '2px 8px', textTransform: 'capitalize' }}
                onClick={() => setFilterRole(role)}
              >
                {role}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
                fontSize: '0.75rem'
              }}
            >
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => (e.target.checked ? followFeed() : setAutoScroll(false))}
              />
              Auto-scroll
            </label>
            {session.status !== 'done' && (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  fontSize: '0.75rem'
                }}
              >
                <input
                  type="checkbox"
                  checked={liveStreaming}
                  onChange={(e) => setLiveStreaming(e.target.checked)}
                />
                Live stream
              </label>
            )}
            <button
              type="button"
              className="btn-ghost btn-sm"
              style={{ fontSize: '0.75rem' }}
              onClick={() => void fetchTranscript()}
              title="Refresh transcript"
            >
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div
            style={{
              padding: '8px 20px',
              color: '#f87171',
              background: 'rgba(239, 68, 68, 0.15)',
              fontSize: '0.8rem'
            }}
          >
            {error}
          </div>
        )}

        <div
          ref={feedRef}
          onScroll={onFeedScroll}
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            minHeight: '280px',
            maxHeight: '520px',
            background: 'var(--bg-primary, #18181b)'
          }}
        >
          {loading && entries.length === 0 ? (
            <p
              className="nexus-project-detail-empty"
              style={{ textAlign: 'center', margin: 'auto' }}
            >
              Loading transcript…
            </p>
          ) : filteredEntries.length === 0 ? (
            <p
              className="nexus-project-detail-empty"
              style={{ textAlign: 'center', margin: 'auto' }}
            >
              No transcript activity recorded yet.
            </p>
          ) : (
            filteredEntries.map((entry, index) => {
              const isTool = entry.role === 'tool'
              const isUser = entry.role === 'user'
              const isAssistant = entry.role === 'assistant'
              const isQuestion =
                entry.content.startsWith('[Question to human]') ||
                entry.content.startsWith('[Agent Question]')
              const isAnswer =
                entry.content.startsWith('[Human Answer]') ||
                entry.content.startsWith('[User answer]')
              const isBlocked =
                entry.content.startsWith('[Defense-in-depth blocked]') ||
                entry.content.startsWith('[Security Violation]')

              let roleBg = 'rgba(100, 116, 139, 0.2)'
              let roleColor = '#cbd5e1'
              let roleLabel: string = entry.role

              if (isTool) {
                roleBg = 'rgba(34, 197, 94, 0.16)'
                roleColor = '#86efac'
                // A call and what it returned are recorded separately, so the
                // feed reads as command then output rather than two Tool rows.
                roleLabel = entry.content.split('\n')[0].endsWith(' →')
                  ? 'Tool result'
                  : 'Tool call'
              } else if (isUser) {
                roleBg = isAnswer ? 'rgba(245, 158, 11, 0.2)' : 'rgba(59, 130, 246, 0.2)'
                roleColor = isAnswer ? '#fde68a' : '#93c5fd'
                roleLabel = isAnswer ? 'Answer' : 'Task / User'
              } else if (isAssistant) {
                roleBg = isQuestion ? 'rgba(234, 179, 8, 0.2)' : 'rgba(168, 85, 247, 0.2)'
                roleColor = isQuestion ? '#fef08a' : '#c084fc'
                roleLabel = isQuestion ? 'Agent question' : 'Assistant'
              } else if (isBlocked) {
                roleBg = 'rgba(239, 68, 68, 0.2)'
                roleColor = '#fca5a5'
                roleLabel = 'Security alert'
              }

              return (
                <div
                  key={`${entry.timestamp}-${index}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    background: isBlocked
                      ? 'rgba(239, 68, 68, 0.08)'
                      : isQuestion
                        ? 'rgba(234, 179, 8, 0.08)'
                        : 'rgba(255, 255, 255, 0.03)',
                    border: `1px solid ${
                      isBlocked
                        ? 'rgba(239, 68, 68, 0.3)'
                        : isQuestion
                          ? 'rgba(234, 179, 8, 0.3)'
                          : 'rgba(255, 255, 255, 0.06)'
                    }`
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.72rem'
                    }}
                  >
                    <span
                      style={{
                        background: roleBg,
                        color: roleColor,
                        padding: '1px 6px',
                        borderRadius: '4px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em'
                      }}
                    >
                      {roleLabel}
                    </span>
                    <span style={{ color: 'var(--text-secondary, #71717a)' }}>
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>

                  <pre
                    style={{
                      margin: 0,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      fontSize: '0.82rem',
                      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
                      color: isBlocked ? '#fca5a5' : isTool ? '#86efac' : '#e4e4e7',
                      lineHeight: 1.45
                    }}
                  >
                    {entry.content}
                  </pre>
                </div>
              )
            })
          )}
        </div>

        <footer
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 20px',
            borderTop: '1px solid var(--border-color, #333)',
            background: 'var(--bg-secondary, #252526)'
          }}
        >
          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #a0a0a0)' }}>
            Showing {filteredEntries.length} of {entries.length} entries
          </span>
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </ModalBackdrop>
  )
}
