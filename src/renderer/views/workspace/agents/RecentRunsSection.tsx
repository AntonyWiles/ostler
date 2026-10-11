import { useEffect, useState } from 'react'
import { formatDuration, formatRelativeTime } from '@shared/format'
import type {
  AgentRunOutcome,
  HarnessSession,
  PlanningWorkItem,
  RecentAgentRun
} from '@shared/nexus-api'
import { Badge, Button, type BadgeTone } from '../../../ui'
import { LiveTranscriptModal } from '../../planning/LiveTranscriptModal'
import { t } from '@shared/i18n'
import { agentRunStateLabel } from '@shared/agent-run-state'

const OUTCOME: Record<AgentRunOutcome, { label: string; tone: BadgeTone }> = {
  accepted: {
    get label() {
      return agentRunStateLabel('accepted')
    },
    tone: 'success'
  },
  discarded: {
    get label() {
      return t('agents:recentRunsSection.discarded')
    },
    tone: 'neutral'
  },
  rejected: {
    get label() {
      return t('agents:recentRunsSection.rejected')
    },
    tone: 'warning'
  },
  ended: {
    get label() {
      return t('agents:recentRunsSection.ended')
    },
    tone: 'neutral'
  }
}

/**
 * The Agents view's Recent runs (P7.2): finished runs, newest first, with
 * their outcome, how long they ran, and links to their task and transcript.
 * `refreshKey` changes whenever the harness state does, so a run appears here
 * as soon as it leaves review.
 */
export function RecentRunsSection({
  projectId,
  refreshKey,
  workItems,
  openWorkItem
}: {
  projectId: string
  refreshKey: unknown
  workItems: PlanningWorkItem[]
  openWorkItem: (item: PlanningWorkItem) => void
}) {
  const [runs, setRuns] = useState<RecentAgentRun[] | null>(null)
  const [transcriptOf, setTranscriptOf] = useState<RecentAgentRun | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.nexusAPI.listRecentAgentRuns(projectId).then((result) => {
      if (!cancelled) setRuns(result.ok ? result.value : [])
    })
    return () => {
      cancelled = true
    }
  }, [projectId, refreshKey])

  return (
    <section className="agents-section" aria-labelledby="agents-recent-runs">
      <header className="agents-section__header">
        <h3 id="agents-recent-runs">{t('agents:recentRunsSection.recentRuns')}</h3>
      </header>
      {runs && runs.length === 0 && (
        <p className="agents-muted">{t('agents:recentRunsSection.finishedAgentRunsShow')}</p>
      )}
      {runs && runs.length > 0 && (
        <ul className="agents-list" aria-label={t('agents:recentRunsSection.recentAgentRuns')}>
          {runs.map((run) => {
            const outcome = OUTCOME[run.outcome]
            const item = run.taskId
              ? workItems.find((candidate) => candidate.linkedHarnessTaskId === run.taskId)
              : undefined
            return (
              <li key={run.sessionId} className="agents-list__row">
                <div className="agents-list__text">
                  <strong>
                    {item?.title ?? run.title} <Badge tone={outcome.tone}>{outcome.label}</Badge>
                  </strong>
                  <small>
                    {[
                      t('agents:recentRunsSection.ranEnded', {
                        duration: formatDuration(run.endedAt - run.startedAt, { long: true }),
                        when: formatRelativeTime(run.endedAt)
                      }),
                      run.detail && run.outcome !== 'discarded' ? run.detail : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="agents-review__actions">
                  {item && (
                    <Button size="sm" variant="ghost" onClick={() => openWorkItem(item)}>
                      {t('agents:recentRunsSection.openTask')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('agents:recentRunsSection.transcriptOf', {
                      title: item?.title ?? run.title
                    })}
                    onClick={() => setTranscriptOf(run)}
                  >
                    {t('agents:recentRunsSection.transcript')}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {transcriptOf && (
        <LiveTranscriptModal
          projectId={projectId}
          session={finishedSession(transcriptOf)}
          onClose={() => setTranscriptOf(null)}
        />
      )}
    </section>
  )
}

/** A finished run as the transcript dialog reads it: done, so nothing streams. */
function finishedSession(run: RecentAgentRun): HarnessSession {
  return {
    id: run.sessionId,
    title: run.title,
    startedAt: new Date(run.startedAt).toISOString(),
    lastUpdate: new Date(run.endedAt).toISOString(),
    statusNote: run.detail,
    status: 'done',
    blocked: false,
    workspace: null,
    token: '',
    lastSeenAt: null,
    taskId: run.taskId,
    provenance: run.provenance
  }
}
