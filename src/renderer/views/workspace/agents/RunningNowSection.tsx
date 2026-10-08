import { useEffect, useState } from 'react'
import { formatDistanceStrict, formatDistanceToNow } from 'date-fns'
import type { HarnessSession, HarnessTask } from '@shared/nexus-api'
import { sessionOwnsTask } from '../../../hooks/usePlanningWorkspace'
import { Badge, Button, Menu, useConfirm } from '../../../ui'
import { Eye } from '../../../ui/icons'
import { sessionEmergencyEntries } from './session-emergency'

type RunAction = (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>

/** Re-renders once a minute, so "running for" and "last activity" stay true. */
function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/**
 * The Agents view's Running now (P7.2): each running agent's task, how long it
 * has run, what it did last, Watch (the live transcript), and its emergency
 * actions, Stop agent and Force end.
 */
export function RunningNowSection({
  projectId,
  sessions,
  tasks,
  busy,
  runHarnessAction,
  openTranscript,
  openSessionReview
}: {
  projectId: string
  sessions: HarnessSession[]
  tasks: HarnessTask[]
  busy: boolean
  runHarnessAction: RunAction
  openTranscript: (sessionId: string) => void
  openSessionReview: (sessionId: string) => void
}) {
  const confirm = useConfirm()
  const now = useMinuteTick()
  return (
    <section className="agents-section" aria-labelledby="agents-running-now">
      <header className="agents-section__header">
        <h3 id="agents-running-now">Running now</h3>
      </header>
      {sessions.length === 0 ? (
        <p className="agents-muted">
          No agent is running. Queued tasks start from the queue below.
        </p>
      ) : (
        <ul className="agents-list" aria-label="Running agents">
          {sessions.map((session) => {
            const task = tasks.find((candidate) => sessionOwnsTask(session, candidate))
            const lastActivity = session.lastSeenAt ?? session.lastUpdate
            return (
              <li key={session.id} className="agents-list__row agents-running">
                <div className="agents-list__text">
                  <strong>
                    {task?.title ?? session.title}{' '}
                    {session.blocked && <Badge tone="warning">Waiting on you</Badge>}
                  </strong>
                  <small>
                    Running for {formatDistanceStrict(new Date(session.startedAt), now)} ·{' '}
                    {session.provenance === 'embedded' ? 'Built-in agent' : 'Connected agent'}
                  </small>
                  <small>
                    Last activity {formatDistanceToNow(new Date(lastActivity), { addSuffix: true })}
                    {session.statusNote ? `: ${session.statusNote}` : ''}
                  </small>
                </div>
                <div className="agents-review__actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Eye}
                    aria-label={`Watch ${task?.title ?? session.title}`}
                    onClick={() => openTranscript(session.id)}
                  >
                    Watch
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openSessionReview(session.id)}>
                    Details…
                  </Button>
                  <Menu
                    label={`Emergency actions for ${task?.title ?? session.title}`}
                    items={sessionEmergencyEntries({
                      projectId,
                      session,
                      confirm,
                      runHarnessAction,
                      busy
                    })}
                    renderTrigger={(trigger) => (
                      <Button {...trigger} size="sm" variant="ghost" className="agents-danger-text">
                        Emergency…
                      </Button>
                    )}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
