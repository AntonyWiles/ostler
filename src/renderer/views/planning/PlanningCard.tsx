import { memo, useEffect, useRef, type MouseEvent } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import type { AgentPill } from '@shared/planning/queue'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { formatTimeInColumn, isAgedInColumn } from './card-aging'
import { cardDateRangeTitle, cardDue } from './card-due'
import { usePeople } from '../../context/PeopleContext'
import { PersonAvatar } from './AssigneeField'
import { taskMenuItems } from './task-menu'
import { plural } from '@shared/plural'
import {
  Badge,
  Button,
  Checkbox,
  Chip,
  ContextMenu,
  IconButton,
  Menu,
  PriorityIcon,
  VisuallyHidden,
  type BadgeTone
} from '../../ui'
import {
  Ban,
  CalendarDays,
  CalendarX2,
  Clock,
  Ellipsis,
  FileDiff,
  Icon,
  Link2,
  ListChecks,
  MessageSquare,
  ListTree,
  PanelRightOpen,
  Paperclip,
  Undo2
} from '../../ui/icons'
import { cardPropsEqual } from './card-memo'
import './PlanningCard.css'

const PILLS: Record<AgentPill, { word: string; tone: BadgeTone }> = {
  queued: { word: 'Queued', tone: 'neutral' },
  running: { word: 'Running', tone: 'info' },
  review: { word: 'Needs review', tone: 'warning' }
}

const MAX_LABELS = 3

/** Clicks on these belong to them, not to the card's "open". */
const INTERACTIVE = 'button, a, input, select, textarea, label, [role="menuitem"]'

/**
 * A task on the Board (design-system.md, "Task card"): a two-line title, one
 * meta row, up to three labels and, while agents are on, an agent pill. Its
 * actions (Open, More) and the selection box appear on hover or focus, so a
 * card at rest shows at most one button: the contextual one when a human
 * decision is waiting. Everything else is in the More and right-click menu.
 *
 * Cards render in their hundreds: no IPC and nothing heavy in here.
 */
export function PlanningCard({
  item,
  ws,
  selected = false,
  selecting = false,
  focused,
  dragging = false,
  subtaskCount = 0,
  onToggle
}: {
  item: PlanningWorkItem
  ws: PlanningWorkspace
  selected?: boolean
  /** This card is the one being dragged. */
  dragging?: boolean
  /** Something on the board is selected, so every card shows its box. */
  selecting?: boolean
  /** The board's keyboard cursor is on this card. */
  focused?: boolean
  subtaskCount?: number
  onToggle?: (checked: boolean) => void
}) {
  // Agent and AI controls appear only while their feature is on (D10, D11).
  const features = useFeatures()
  const status = ws.projectedStatus(item)
  const changedAt = ws.lastStatusChangeAt.get(item.id) ?? item.createdAt
  const now = Date.now()
  const aged = isAgedInColumn(changedAt, now)
  const unmet = ws.unmetDependencies(item)
  const blockerCount = ws.openBlockersByWorkItem.get(item.id) ?? 0
  const sourceChanged = ws.changedSourceWorkItemIds.has(item.id)
  const attachedCount = ws.attachmentCounts[item.id] ?? 0
  const commentCount = ws.commentCounts?.[item.id] ?? 0
  const due = item.targetDate ? cardDue(item.targetDate, status === 'done') : null
  const rangeTitle = cardDateRangeTitle(item.startDate, item.targetDate, status === 'done')
  const people = usePeople()
  const assignee = item.assigneeId ? people.byId.get(item.assigneeId) : undefined
  const checklistTotal = item.acceptanceCriteria.length
  const checklistDone = item.checkedCriteria.length
  // Built when a menu opens, not for each of hundreds of cards on every render (P9.1).
  const menuItems = () => taskMenuItems(item, ws, features)

  // Agent facts, read only while agents are on.
  const pill = features.agents ? ws.agentPillOf(item) : null
  const agentSession = features.agents ? ws.sessionForWorkItem(item) : null
  const reviewSession = features.agents ? ws.reviewSessionForItem(item) : null
  const rejections = features.agents ? (ws.harnessTaskFor(item)?.rejections ?? []) : []
  const queuePosition = pill === 'queued' ? ws.queuePositionOf(item) : -1
  const queueWait = pill === 'queued' ? ws.queueWaitOf(item) : 0
  const held = features.agents && status === 'blocked' && item.linkedHarnessTaskId !== null

  // Keep the keyboard cursor on screen: columns scroll independently, so a
  // card reached with j/k can otherwise land below the fold. Focus follows
  // the cursor, so a screen reader says the card and a closed drawer gives
  // focus back to it (P9.2), unless focus is in a field or an open dialog.
  const cardRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const card = cardRef.current
    if (!focused || !card) return
    card.scrollIntoView({ block: 'nearest' })
    if (shouldFollowCursor(document.activeElement)) card.focus({ preventScroll: true })
  }, [focused])

  const contextual = features.agents ? contextualAction() : null

  /**
   * The one button a card may show at rest: a decision only a person can
   * make. A card in review is that decision, and anything depending on it
   * waits until it is made; so is an agent that asked a question.
   */
  function contextualAction() {
    if (reviewSession) {
      const waiting = ws.dependentsWaitingOn(item)
      return {
        note:
          waiting.length > 0
            ? `Finished. Your decision releases ${waiting.length} waiting task${waiting.length === 1 ? '' : 's'}.`
            : 'Finished. Waiting on your accept or discard.',
        label: 'Review changes',
        title:
          waiting.length > 0
            ? `Accept or discard this agent run. Waiting on it: ${waiting.map((task) => task.title).join(', ')}`
            : 'Accept or discard the changes from this finished agent run',
        run: () => ws.setReviewSessionId(reviewSession.id)
      }
    }
    if (agentSession?.blocked) {
      return {
        note: 'The agent asked a question.',
        label: 'See what it needs',
        title: 'Open the agent run to see what it is waiting for',
        run: () => ws.setTranscriptSessionId(agentSession.id)
      }
    }
    const inReview = ws.unmetDependenciesInReview(item)
    if (inReview.length > 0) {
      const first = inReview[0]
      return {
        note: `Waiting on your review of “${first.title}”${inReview.length > 1 ? ` and ${inReview.length - 1} more` : ''}.`,
        label: 'Review changes',
        title: `"${first.title}" is finished and waiting on an accept or discard. Deciding it releases this task.`,
        run: () => {
          const session = ws.reviewSessionForItem(first)
          if (session) ws.setReviewSessionId(session.id)
          else ws.openWorkItem(first)
        }
      }
    }
    return null
  }

  const pillTitle = (() => {
    if (!pill) return undefined
    const parts = [ws.executionLabel(item) ?? PILLS[pill].word]
    if (held) parts.push('Drag it back to Ready to release it.')
    if (queueWait > 0)
      parts.push(
        `Starts on its own once ${queueWait} task${queueWait === 1 ? '' : 's'} it depends on are done.`
      )
    if (queuePosition === 0) parts.push('Next in the queue.')
    if (queuePosition > 0) parts.push(`${queuePosition} ahead in the queue.`)
    if (agentSession && !agentSession.blocked) parts.push('Open its menu to watch the run.')
    return parts.join(' ')
  })()

  const openFromCard = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest(INTERACTIVE)) return
    ws.openWorkItem(item)
  }

  const className = [
    'task-card',
    'nexus-planning-card',
    dragging && 'is-dragging',
    focused && 'nexus-planning-card--focused is-cursor',
    selected && 'is-selected',
    selecting && 'is-selecting'
  ]
    .filter(Boolean)
    .join(' ')

  const age = formatTimeInColumn(changedAt, now)
  const ageTitle = `In this column ${age === 'now' ? 'since just now' : `for ${age}`}: status changed ${new Date(changedAt).toLocaleString()}`

  return (
    <ContextMenu label={`Actions for ${item.title}`} items={menuItems}>
      <article
        ref={cardRef}
        className={className}
        aria-label={item.title}
        // Focusable for the j/k cursor, not a Tab stop of its own: Tab
        // reaches its buttons.
        tabIndex={-1}
        data-status={status}
        // A queued-but-unclaimed card can still be dragged: dropping it on
        // Blocked holds its queue entry and dragging it back releases it. Once
        // an agent has it, or it is finished, the move is no longer the
        // board's to make.
        draggable={
          !ws.busy && (!item.linkedHarnessTaskId || status === 'ready' || status === 'blocked')
        }
        onClick={openFromCard}
        onDragStart={(event) => {
          ws.setDraggingWorkItemId(item.id)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', item.id)
        }}
        onDragEnd={() => {
          ws.setDraggingWorkItemId(null)
          ws.setDragOverStatus(null)
          ws.setDragOverLaneId(null)
        }}
      >
        <div className="task-card__top">
          {onToggle && (
            <Checkbox
              label={null}
              aria-label={`Select ${item.title}`}
              className="task-card__select"
              checked={selected}
              onChange={(event) => onToggle(event.target.checked)}
            />
          )}
          <h3 className="task-card__title" title={item.title}>
            {item.title}
          </h3>
          <div className="task-card__actions">
            <IconButton
              label={`Open ${item.title}`}
              icon={PanelRightOpen}
              size="sm"
              onClick={() => ws.openWorkItem(item)}
            />
            <Menu
              label={`More actions for ${item.title}`}
              items={menuItems}
              placement="bottom-end"
              renderTrigger={(trigger) => (
                <IconButton
                  {...trigger}
                  label={`More actions for ${item.title}`}
                  icon={Ellipsis}
                  size="sm"
                />
              )}
            />
          </div>
        </div>

        <div className="task-card__meta">
          {item.priority !== 'medium' && <PriorityIcon priority={item.priority} />}
          {due && (
            <span className={`task-card__due is-${due.tone}`} title={rangeTitle ?? due.title}>
              {/* Overdue has its own icon, not only its colour (P9.2, WCAG 1.4.1). */}
              <Icon icon={due.tone === 'overdue' ? CalendarX2 : CalendarDays} />
              {due.text}
              {due.tone === 'overdue' && <VisuallyHidden> (overdue)</VisuallyHidden>}
            </span>
          )}
          {!due && rangeTitle && (
            <span title={rangeTitle}>
              <Icon icon={CalendarDays} label={rangeTitle} />
            </span>
          )}
          {assignee && (
            <span className="task-card__assignee" title={`Assigned to ${assignee.name}`}>
              <PersonAvatar person={assignee} />
            </span>
          )}
          {checklistTotal > 0 && (
            <span
              className={`task-card__checklist${checklistDone === checklistTotal ? ' is-complete' : ''}`}
              title={`Checklist: ${checklistDone} of ${checklistTotal} done`}
            >
              <Icon icon={ListChecks} />
              {checklistDone}/{checklistTotal}
              <VisuallyHidden> checklist items done</VisuallyHidden>
            </span>
          )}
          {commentCount > 0 && (
            <span title={plural(commentCount, 'comment')}>
              <Icon icon={MessageSquare} />
              {commentCount}
              <VisuallyHidden> {commentCount === 1 ? 'comment' : 'comments'}</VisuallyHidden>
            </span>
          )}
          {subtaskCount > 0 && (
            <span title={`${subtaskCount} subtask${subtaskCount === 1 ? '' : 's'}`}>
              <Icon icon={ListTree} />
              {subtaskCount}
            </span>
          )}
          {/* Only what is still outstanding: "3 dependencies" never said
              whether any were open, which is all a board reader needs. */}
          {unmet.length > 0 && (
            <span
              className="task-card__waiting"
              title={`Waiting on: ${unmet.map((dependency) => dependency.title).join(', ')}`}
            >
              <Icon icon={Link2} />
              Waiting on {unmet.length}
            </span>
          )}
          {attachedCount > 0 && (
            <span title={`${attachedCount} Library item${attachedCount === 1 ? '' : 's'} attached`}>
              <Icon icon={Paperclip} label="Attachments" />
              {attachedCount}
            </span>
          )}
          {sourceChanged && (
            <span
              className="task-card__warn"
              title="A Library source changed since this task was written. Open it to re-draft."
            >
              <Icon icon={FileDiff} label="Source changed" />
            </span>
          )}
          {blockerCount > 0 && (
            <span
              className="task-card__danger"
              title={`${blockerCount} open blocker${blockerCount === 1 ? '' : 's'} reported against this task`}
            >
              <Icon icon={Ban} />
              {blockerCount} blocker{blockerCount === 1 ? '' : 's'}
            </span>
          )}
          {rejections.length > 0 && (
            <span
              className="task-card__warn"
              title={`Rejected ${rejections.length === 1 ? 'once' : `${rejections.length} times`}: “${rejections[rejections.length - 1].reason}”`}
            >
              <Icon icon={Undo2} />
              Rejected
            </span>
          )}
          <span className={`task-card__age${aged ? ' is-aged' : ''}`} title={ageTitle}>
            <Icon icon={Clock} label={ageTitle} />
            {aged && age}
          </span>
        </div>

        {(item.labels.length > 0 || pill) && (
          <div className="task-card__chips">
            {pill && (
              <Badge tone={PILLS[pill].tone} className="task-card__pill" title={pillTitle}>
                {PILLS[pill].word}
              </Badge>
            )}
            {item.labels.slice(0, MAX_LABELS).map((label) => (
              <Chip key={label} className="task-card__label" color={ws.labelColor(label)}>
                {label}
              </Chip>
            ))}
            {item.labels.length > MAX_LABELS && (
              <span
                className="task-card__more-labels"
                title={item.labels.slice(MAX_LABELS).join(', ')}
              >
                +{item.labels.length - MAX_LABELS}
              </span>
            )}
          </div>
        )}

        {contextual && (
          <div className="task-card__decision">
            <p>{contextual.note}</p>
            <Button size="sm" variant="secondary" title={contextual.title} onClick={contextual.run}>
              {contextual.label}
            </Button>
          </div>
        )}
      </article>
    </ContextMenu>
  )
}

/**
 * The card as the Board renders it: skips a render unless its own props or
 * the workspace data it reads changed (`card-memo.ts`, P9.1).
 */
export const MemoPlanningCard = memo(PlanningCard, cardPropsEqual)

/** Whether the j/k cursor may take focus from what has it now. */
function shouldFollowCursor(active: Element | null): boolean {
  if (!active || active === document.body) return true
  if (active.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return false
  if (active instanceof HTMLSelectElement || (active as HTMLElement).isContentEditable) return false
  return true
}
