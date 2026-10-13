import { useEffect, useState } from 'react'
import { formatDuration, formatRelativeTime } from '@shared/format'
import type { HarnessSession, HarnessTask } from '@shared/nexus-api'
import { sessionOwnsTask } from '../../../hooks/usePlanningWorkspace'
import { Badge, Button, Menu, useConfirm } from '../../../ui'
import { Eye } from '../../../ui/icons'
import { sessionEmergencyEntries } from './session-emergency'
import { SendGuidanceButton } from '../../planning/SendGuidance'
import { t } from '@shared/i18n'
import { agentRunStateLabel } from '@shared/agent-run-state'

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
        <h3 id="agents-running-now">{t('agents:runningNowSection.runningNow')}</h3>
      </header>
      {sessions.length === 0 ? (
        <p className="agents-muted">{t('agents:runningNowSection.noAgentRunningQueued')}</p>
      ) : (
        <ul className="agents-list" aria-label={t('agents:runningNowSection.runningAgents')}>
          {sessions.map((session) => {
            const task = tasks.find((candidate) => sessionOwnsTask(session, candidate))
            const lastActivity = session.lastSeenAt ?? session.lastUpdate
            return (
              <li key={session.id} className="agents-list__row agents-running">
                <div className="agents-list__text">
                  <strong>
                    {task?.title ?? session.title}{' '}
                    {session.blocked && (
                      <Badge tone="warning">{agentRunStateLabel('waitingForYou')}</Badge>
                    )}
                  </strong>
                  <small>
                    {session.provenance === 'embedded'
                      ? t('agents:runningNowSection.runningForBuiltIn', {
                          duration: formatDuration(now - Date.parse(session.startedAt), {
                            long: true
                          })
                        })
                      : t('agents:runningNowSection.runningForConnected', {
                          duration: formatDuration(now - Date.parse(session.startedAt), {
                            long: true
                          })
                        })}
                  </small>
                  {session.workspace?.setup?.status === 'running' && (
                    <small>
                      {t('agents:runningNowSection.preparingWorkspaceCommand', {
                        command: session.workspace.setup.command ?? ''
                      })}
                    </small>
                  )}
                  {session.workspace?.setup?.status === 'cancelled' && (
                    <small>{t('agents:runningNowSection.workspaceSetupCancelled')}</small>
                  )}
                  <small>
                    {session.statusNote
                      ? t('agents:runningNowSection.lastActivityNote', {
                          when: formatRelativeTime(Date.parse(lastActivity), now),
                          note: session.statusNote
                        })
                      : t('agents:runningNowSection.lastActivityWhen', {
                          when: formatRelativeTime(Date.parse(lastActivity), now)
                        })}
                  </small>
                </div>
                <div className="agents-review__actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Eye}
                    aria-label={t('agents:runningNowSection.watchTitle', {
                      title: task?.title ?? session.title
                    })}
                    onClick={() => openTranscript(session.id)}
                  >
                    {t('agents:runningNowSection.watch')}
                  </Button>
                  <SendGuidanceButton
                    projectId={projectId}
                    session={session}
                    runTitle={task?.title ?? session.title}
                  />
                  <Button size="sm" variant="ghost" onClick={() => openSessionReview(session.id)}>
                    {t('agents:runningNowSection.details')}
                  </Button>
                  <Menu
                    label={t('agents:runningNowSection.emergencyFor', {
                      title: task?.title ?? session.title
                    })}
                    items={sessionEmergencyEntries({
                      projectId,
                      session,
                      confirm,
                      runHarnessAction,
                      busy
                    })}
                    renderTrigger={(trigger) => (
                      <Button {...trigger} size="sm" variant="ghost" className="agents-danger-text">
                        {t('agents:runningNowSection.emergency')}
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
