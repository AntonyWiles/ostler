import { daysFromToday, formatIsoDate, formatIsoDateShort } from '../dates'
import { t } from '../i18n'
import type { PlanningChecklistDetail, PlanningWorkItem } from '../nexus-api/planning-types'

/**
 * A checklist item's date as its chip says it (N2.2): "Today", "Tomorrow",
 * the weekday in the coming week ("Fri"), else the short date ("8 Oct").
 */
export function checklistDateLabel(value: string, today: Date = new Date()): string {
  const days = daysFromToday(value, today)
  if (days === 0) return t('common:date.today')
  if (days === 1) return t('common:date.tomorrow')
  if (days !== null && days > 1 && days < 7) return formatIsoDate(value, { weekday: 'short' })
  return formatIsoDateShort(value, today)
}

/**
 * The task's next dated, unticked checklist item when it comes before the
 * task's own due date, or the task has none (N2.2): the card's "Next: …".
 */
export function nextDatedChecklistItem(
  item: Pick<PlanningWorkItem, 'checklistDetails' | 'checkedCriteria' | 'targetDate'>
): (PlanningChecklistDetail & { dueDate: string }) | null {
  const ticked = new Set(item.checkedCriteria)
  let next: (PlanningChecklistDetail & { dueDate: string }) | null = null
  for (const detail of item.checklistDetails ?? []) {
    if (!detail.dueDate || ticked.has(detail.text)) continue
    if (!next || detail.dueDate < next.dueDate) next = { ...detail, dueDate: detail.dueDate }
  }
  if (!next) return null
  return item.targetDate && next.dueDate >= item.targetDate ? null : next
}
