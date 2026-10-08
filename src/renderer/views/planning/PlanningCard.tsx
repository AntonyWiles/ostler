import { useEffect, useRef } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { formatTimeInColumn, isAgedInColumn } from './card-aging'
import {
  Ban,
  Check,
  Copy,
  Ellipsis,
  FileDiff,
  Flag,
  Icon,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  TriangleAlert
} from '../../ui/icons'

export function PlanningCard({
  item,
  ws,
  selected,
  focused,
  onToggle
}: {
  item: PlanningWorkItem
  ws: PlanningWorkspace
  selected?: boolean
  /** The board's keyboard cursor is on this card. */
  focused?: boolean
  onToggle?: (checked: boolean) => void
}) {
  // Agent and AI controls appear only while their feature is on (D10, D11).
  const features = useFeatures()
  const changedAt = ws.lastStatusChangeAt.get(item.id) ?? item.createdAt
  const queuePosition = ws.queuePositionOf(item)
  const queueWait = ws.queueWaitOf(item)
  const agentSession = ws.sessionForWorkItem(item)
  const aged = isAgedInColumn(changedAt, Date.now())
  const unmet = ws.unmetDependencies(item)
  // A card in Review is a decision waiting on a person, and anything depending
  // on it cannot move until that decision is made. Both halves of that have to
  // be visible here: on the board, not behind the harness dialog.
  const reviewSession = ws.reviewSessionForItem(item)
  const blockedDependents = reviewSession ? ws.dependentsWaitingOn(item) : []
  const dependenciesInReview = ws.unmetDependenciesInReview(item)
  const blockerCount = ws.openBlockersByWorkItem.get(item.id) ?? 0
  const sourceChanged = ws.changedSourceWorkItemIds.has(item.id)
  const attachedCount = ws.attachmentCounts[item.id] ?? 0
  // This card's own copy confirmation. Every card renders the handoff glyph,
  // so a workspace-wide "something was copied" flag ticked all of them.
  const handoffCopied = ws.handoffCopiedId === item.id
  const overdue =
    item.targetDate !== null &&
    ws.projectedStatus(item) !== 'done' &&
    new Date(item.targetDate).getTime() < Date.now()

  // Keep the keyboard cursor on screen: columns scroll independently, so a
  // card reached with j/k can otherwise land below the fold.
  const cardRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focused) cardRef.current?.scrollIntoView({ block: 'nearest' })
  }, [focused])

  return (
    <article
      ref={cardRef}
      className={`nexus-planning-card${ws.draggingWorkItemId === item.id ? ' nexus-planning-card--dragging' : ''}${aged ? ' nexus-planning-card--aged' : ''}${focused ? ' nexus-planning-card--focused' : ''}`}
      // A queued-but-unclaimed card can still be dragged: dropping it on
      // Blocked holds its queue entry and dragging it back releases it. Once an
      // agent has it, or it is finished, the move is no longer the board's to
      // make.
      draggable={
        !ws.busy &&
        (!item.linkedHarnessTaskId ||
          ws.projectedStatus(item) === 'ready' ||
          ws.projectedStatus(item) === 'blocked')
      }
      onContextMenu={(event) => {
        event.preventDefault()
        ws.setWorkItemMenu({
          itemId: item.id,
          x: event.clientX,
          y: event.clientY
        })
      }}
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
      <div className="nexus-planning-card-meta">
        {onToggle && (
          <label className="nexus-planning-card-select">
            <input
              type="checkbox"
              checked={selected}
              onChange={(event) => onToggle(event.target.checked)}
              aria-label={`Select ${item.title}`}
            />
          </label>
        )}
        <span className={`nexus-planning-priority nexus-planning-priority--${item.priority}`}>
          {item.priority}
        </span>
        {item.milestoneId && (
          <span title="Milestone">
            <Icon icon={Flag} /> {ws.milestoneNames.get(item.milestoneId) ?? 'Milestone'}
          </span>
        )}
        {ws.goalIdForItem(item) && (
          <span title="Goal">
            <Icon icon={Target} /> {ws.goalNames.get(ws.goalIdForItem(item)!) ?? 'Goal'}
          </span>
        )}
        {item.taskCode && (
          <span title={item.phaseName ? `Phase ${item.phaseCode}: ${item.phaseName}` : 'Task code'}>
            {item.taskCode}
          </span>
        )}
        {/* Age rides in the meta row rather than owning a line of its own: it is
            one short token, and a dedicated row cost every card ~18px. */}
        <span
          className="nexus-planning-card-aging"
          title={`Status changed ${new Date(changedAt).toLocaleString()}`}
        >
          {formatTimeInColumn(changedAt, Date.now())}
        </span>
        <div className="nexus-planning-card-glyphs">
          {ws.projectedStatus(item) !== 'done' && !item.linkedHarnessTaskId && (
            <button
              title="Mark done"
              aria-label={`Mark ${item.title} done`}
              onClick={() => void ws.moveWorkItem(item, 'done')}
            >
              <Icon icon={Check} />
            </button>
          )}
          {features.ai && (
            <button
              className="btn-ai"
              title="Edit with AI"
              aria-label={`Edit ${item.title} with AI`}
              onClick={() => void ws.improveSpecificWorkItem(item)}
            >
              <Icon icon={Sparkles} />
            </button>
          )}
          <button
            title="More actions"
            aria-label={`More actions for ${item.title}`}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              ws.setWorkItemMenu({
                itemId: item.id,
                x: rect.right,
                y: rect.bottom
              })
            }}
          >
            <Icon icon={Ellipsis} />
          </button>
          {!item.linkedHarnessTaskId && (
            <button
              className="danger"
              title="Delete"
              aria-label={`Delete ${item.title}`}
              onClick={() => void ws.deleteWorkItem(item)}
            >
              <Icon icon={Trash2} />
            </button>
          )}
        </div>
      </div>
      <h3>
        <button type="button" onClick={() => ws.openWorkItem(item)}>
          {item.title}
        </button>
      </h3>
      {features.agents && ws.executionLabel(item) && (
        <div className="nexus-planning-execution-state">
          <span /> {ws.executionLabel(item)}
        </div>
      )}
      {features.agents && item.autoQueue && (
        <div className="nexus-auto-queue-badge">
          <Icon icon={RefreshCw} /> Auto-continue
        </div>
      )}
      {item.description && <p>{item.description}</p>}
      {(item.targetDate ||
        item.dependencyIds.length > 0 ||
        blockerCount > 0 ||
        sourceChanged ||
        attachedCount > 0) && (
        <div className="nexus-planning-card-signals">
          {item.targetDate && (
            <span
              className={overdue ? 'is-overdue' : undefined}
              title={overdue ? `Due date passed (${item.targetDate})` : `Due ${item.targetDate}`}
            >
              {overdue && <Icon icon={TriangleAlert} />}Due {item.targetDate}
            </span>
          )}
          {/* "3 dependencies" never said whether any were outstanding, which is
              the only thing a board reader needs from it. */}
          {item.dependencyIds.length > 0 && (
            <span
              className={unmet.length > 0 ? 'is-blocked' : 'is-clear'}
              title={
                unmet.length > 0
                  ? `Waiting on: ${unmet.map((dependency) => dependency.title).join(', ')}`
                  : `All ${item.dependencyIds.length} dependencies are done`
              }
            >
              {unmet.length > 0
                ? `${unmet.length} of ${item.dependencyIds.length} deps open`
                : `deps clear`}
            </span>
          )}
          {blockerCount > 0 && (
            <span className="is-blocked" title="Open blockers reported against this task">
              <Icon icon={Ban} /> {blockerCount} blocker{blockerCount === 1 ? '' : 's'}
            </span>
          )}
          {sourceChanged && (
            <span
              className="is-source-changed"
              title="A library source changed since this task was written. Open it to re-draft."
            >
              <Icon icon={FileDiff} /> Source changed
            </span>
          )}
          {attachedCount > 0 && (
            <span title="Library items attached to this task">{attachedCount} attached</span>
          )}
        </div>
      )}
      {item.labels.length > 0 && (
        <div className="nexus-planning-labels">
          {item.labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      )}
      {/* A rejection is only worth recording if whoever sees this card next is
          told about it. */}
      {features.agents &&
        (ws.harnessTaskFor(item)?.rejections?.length ?? 0) > 0 &&
        (() => {
          const rejections = ws.harnessTaskFor(item)!.rejections!
          const latest = rejections[rejections.length - 1]
          return (
            <div className="nexus-planning-card-review">
              <span className="nexus-planning-card-review-note" title={latest.reason}>
                Rejected {rejections.length === 1 ? 'once' : `${rejections.length} times`} — “
                {latest.reason.length > 90 ? `${latest.reason.slice(0, 90)}…` : latest.reason}”
              </span>
            </div>
          )
        })()}
      {features.agents && ws.projectedStatus(item) === 'blocked' && item.linkedHarnessTaskId && (
        <div className="nexus-planning-card-review">
          <span className="nexus-planning-card-review-note">
            Held in the queue — no agent will take it. Drag it back to Ready to release it.
          </span>
        </div>
      )}
      {features.agents && reviewSession && (
        <div className="nexus-planning-card-review">
          <span className="nexus-planning-card-review-note">
            {blockedDependents.length > 0
              ? `Finished — your decision releases ${blockedDependents.length} blocked item${
                  blockedDependents.length === 1 ? '' : 's'
                }`
              : 'Finished — waiting on your accept or discard'}
          </span>
          <button
            type="button"
            className="nexus-planning-start-button"
            title={
              blockedDependents.length > 0
                ? `Accept or discard this workspace. Waiting on it: ${blockedDependents
                    .map((dependent) => dependent.title)
                    .join(', ')}`
                : 'Accept or discard the changes from this finished agent run. A run that changed nothing can be accepted as it is.'
            }
            onClick={() => ws.setReviewSessionId(reviewSession.id)}
          >
            Review &amp; accept…
          </button>
        </div>
      )}
      {features.agents && dependenciesInReview.length > 0 && (
        <div className="nexus-planning-card-review">
          {/* The exact deadlock this board kept hiding: the thing in the way is
              finished and merely un-accepted, which no card used to say. */}
          <span className="nexus-planning-card-review-note">
            Blocked by finished work awaiting review
          </span>
          {dependenciesInReview.map((dependency) => (
            <button
              key={dependency.id}
              type="button"
              className="nexus-planning-start-button"
              title={`"${dependency.title}" is finished and waiting on an accept or discard. Deciding it releases this item.`}
              onClick={() => {
                const session = ws.reviewSessionForItem(dependency)
                if (session) ws.setReviewSessionId(session.id)
                else ws.openWorkItem(dependency)
              }}
            >
              Accept “{dependency.title}” to unblock
            </button>
          ))}
        </div>
      )}
      {features.agents && (
        <div className="nexus-planning-card-actions">
          {/* Once an agent claims the task the card had nothing left to say: the
            queue position disappears and the Start button is gone, so the one
            moment the reader most wants to look inside was the one moment the
            board offered no way in. */}
          {agentSession && (
            <button
              type="button"
              className={`nexus-planning-watch-button${agentSession.blocked ? ' is-blocked' : ''}`}
              title={
                agentSession.blocked
                  ? 'This agent asked a question and is waiting. Open its transcript to see what it needs.'
                  : 'Watch this agent live: every message, tool call and command it runs.'
              }
              onClick={() => ws.setTranscriptSessionId(agentSession.id)}
            >
              <span className="status-dot status-dot-active" />
              {agentSession.blocked ? 'Agent waiting on you' : 'Agent working'}
              <span className="nexus-planning-watch-button-cue">Watch</span>
            </button>
          )}
          {item.status === 'ready' && !item.linkedHarnessTaskId && (
            <button
              type="button"
              className="nexus-planning-queue-button"
              disabled={ws.busy}
              title={
                ws.dependenciesComplete(item)
                  ? 'Add this task to the agent queue'
                  : 'Queue it now: it waits in the queue and starts on its own once its dependencies are done'
              }
              onClick={() => void ws.queueWorkItem(item)}
            >
              {ws.isBusyOn(item.id) ? 'Queueing…' : 'Queue for agent'}
            </button>
          )}
          {queueWait > 0 && (
            <div className="nexus-planning-execution-actions">
              <span
                className="nexus-planning-queue-position"
                title="Queued. It starts on its own once the work it depends on is finished — no action needed."
              >
                Waiting on {queueWait} {queueWait === 1 ? 'dependency' : 'dependencies'}
              </span>
            </div>
          )}
          {queuePosition >= 0 && (
            <div className="nexus-planning-execution-actions">
              {queuePosition === 0 ? (
                <button
                  type="button"
                  className="nexus-planning-start-button"
                  disabled={!ws.canStartAgent(item)}
                  title={
                    ws.workspaceSlotsFull
                      ? 'All agent workspaces are in use. Review or discard one first.'
                      : 'Run this task now with the built-in agent.'
                  }
                  onClick={() => void ws.startWorkItemAgent(item)}
                >
                  {ws.isBusyOn(item.id) ? (
                    'Starting…'
                  ) : (
                    <>
                      <Icon icon={Play} /> Run now
                    </>
                  )}
                </button>
              ) : (
                <span className="nexus-planning-queue-position">
                  {queuePosition} ahead in queue
                </span>
              )}
              <button
                type="button"
                className="nexus-planning-handoff-glyph"
                aria-label={
                  handoffCopied
                    ? `Copied the connected agent prompt for ${item.title}`
                    : `Copy a connected agent prompt for ${item.title}`
                }
                title={
                  handoffCopied
                    ? 'Copied to the clipboard'
                    : 'Copy what a connected agent needs to take this task'
                }
                onClick={() => void ws.copyAgentHandoff(item)}
              >
                <Icon icon={handoffCopied ? Check : Copy} />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
