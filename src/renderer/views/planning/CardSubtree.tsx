import type { PlanningWorkItem } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import type { ExpandedCards } from '../../hooks/useExpandedCards'
import { VisuallyHidden } from '../../ui'
import { Circle, CircleCheck, Icon } from '../../ui/icons'
import { MemoPlanningCard } from './PlanningCard'

/**
 * A task's live subtasks: open ones first, so the work still to do leads,
 * then finished ones; each part in phase order and then in its own order.
 */
export function childrenOf(ws: PlanningWorkspace, parentId: string): PlanningWorkItem[] {
  const done = (item: PlanningWorkItem) => (ws.projectedStatus(item) === 'done' ? 1 : 0)
  return [...(ws.subtasksByParent.get(parentId) ?? [])].sort(
    (a, b) =>
      done(a) - done(b) ||
      (a.subtaskPhaseNumber ?? 0) - (b.subtaskPhaseNumber ?? 0) ||
      (a.orderKey ?? '').localeCompare(b.orderKey ?? '') ||
      a.createdAt - b.createdAt
  )
}

/**
 * What an unfolded Board card holds, under it: its checklist items, then a
 * full card for each subtask. A subtask's card works as any card does (a
 * click opens it, it drags to another column, its menu) and unfolds in turn.
 * The checklist only reads: it is ticked in the drawer.
 */
export function CardSubtree({
  item,
  ws,
  expansion
}: {
  item: PlanningWorkItem
  ws: PlanningWorkspace
  expansion: ExpandedCards
}) {
  const children = childrenOf(ws, item.id)
  const checked = new Set(item.checkedCriteria)
  return (
    <div
      className="card-tree"
      role="group"
      aria-label={t('tasks:cardTree.label', { title: item.title })}
    >
      {item.acceptanceCriteria.length > 0 && (
        <ul className="card-tree__checklist">
          {item.acceptanceCriteria.map((text, index) => {
            const done = checked.has(text)
            return (
              <li key={`check-${index}`} className={`card-tree__check${done ? ' is-done' : ''}`}>
                <Icon icon={done ? CircleCheck : Circle} />
                <span className="card-tree__text">{text}</span>
                {done && <VisuallyHidden> {t('tasks:cardTree.done')}</VisuallyHidden>}
              </li>
            )
          })}
        </ul>
      )}
      {children.length > 0 && (
        <div className="card-tree__children">
          {children.map((child) => (
            <MemoPlanningCard
              key={child.id}
              item={child}
              ws={ws}
              nested
              dragging={child.id === ws.draggingWorkItemId}
              subtaskCount={ws.subtasksByParent.get(child.id)?.length ?? 0}
              expansion={expansion}
            />
          ))}
        </div>
      )}
    </div>
  )
}
