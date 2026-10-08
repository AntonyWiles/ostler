import { plural } from '@shared/plural'
import type { PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { NeedsYouList, type NeedsYouItem } from '../../components/NeedsYouList'
import { Card, EmptyState, Section, StatusBadge } from '../../ui'
import { CircleCheck, Icon } from '../../ui/icons'
import { AgentQuestionsPanel } from './AgentQuestionsPanel'
import { BlockersPanel } from './BlockersPanel'

/** What waits for the human in this project: the same list Home shows. */
export function needsYouItems(ws: PlanningWorkspace, agents: boolean): NeedsYouItem[] {
  return [
    ...ws.blockedNow.map(
      (item): NeedsYouItem => ({
        id: `blocked:${item.id}`,
        kind: 'blocked',
        title: item.title,
        onOpen: () => ws.openWorkItem(item)
      })
    ),
    ...(agents
      ? [
          ...ws.pendingQuestions.map(
            (question): NeedsYouItem => ({
              id: `question:${question.id}`,
              kind: 'question',
              title: question.question,
              context: 'Answer below'
            })
          ),
          ...ws.reviewSessions.map(
            (session): NeedsYouItem => ({
              id: `review:${session.id}`,
              kind: 'review',
              title: session.title,
              context: 'Accept or discard the changes',
              onOpen: () => ws.openSessionWorkItem(session)
            })
          )
        ]
      : [])
  ]
}

/**
 * The Overview's work sections, in order: Needs you (blocked tasks, and with
 * agents on their questions, reported blockers and changes to review), In
 * progress, then Up next.
 */
export function OverviewWork({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  const needsYou = needsYouItems(ws, features.agents)

  return (
    <>
      <Section title="Needs you">
        {needsYou.length === 0 ? (
          <Card>
            <p className="overview-quiet">
              <Icon icon={CircleCheck} />
              {features.agents
                ? 'Nothing is blocked, and no agent is waiting on you.'
                : 'Nothing is blocked.'}
            </p>
          </Card>
        ) : (
          <NeedsYouList items={needsYou} />
        )}
        {features.agents && <AgentQuestionsPanel ws={ws} />}
        {features.agents && <BlockersPanel ws={ws} projectId={ws.projectId} />}
      </Section>

      <Section title="In progress">
        {ws.activeNow.length === 0 ? (
          <Card>
            <p className="overview-quiet">No tasks are in progress.</p>
          </Card>
        ) : (
          <TaskRows
            label="In progress"
            items={ws.activeNow}
            hint={(item) => ws.executionLabel(item) ?? undefined}
            onOpen={ws.openWorkItem}
          />
        )}
      </Section>

      <Section title="Up next" description="Ready tasks, with what each one is waiting on.">
        {ws.readyNow.length === 0 ? (
          <EmptyState
            headingLevel={3}
            title="Nothing is ready"
            description="Move a task to Ready on the board when it is clear enough to start."
          />
        ) : (
          <TaskRows
            label="Up next"
            items={ws.readyNow}
            hint={(item) => readyHint(ws.unmetDependencies(item).length, features.agents)}
            onOpen={ws.openWorkItem}
          />
        )}
      </Section>
    </>
  )
}

/** The dependency hint for a Ready task, in plain words. */
export function readyHint(waiting: number, agents: boolean): string {
  if (waiting === 0) return 'Nothing in the way'
  if (agents)
    return `Can be queued now; starts once the ${plural(waiting, 'task')} it depends on ${waiting === 1 ? 'is' : 'are'} done`
  return `Waiting on ${plural(waiting, 'task')}`
}

function TaskRows({
  label,
  items,
  hint,
  onOpen
}: {
  label: string
  items: PlanningWorkItem[]
  hint: (item: PlanningWorkItem) => string | undefined
  onOpen: (item: PlanningWorkItem) => void
}) {
  return (
    <ul className="overview-rows" aria-label={label}>
      {items.map((item) => {
        const text = hint(item)
        return (
          <li key={item.id}>
            <button type="button" className="overview-row" onClick={() => onOpen(item)}>
              <StatusBadge status={item.status} iconOnly />
              <span className="overview-row__title" title={item.title}>
                {item.title}
              </span>
              {text && <span className="overview-row__hint">{text}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
