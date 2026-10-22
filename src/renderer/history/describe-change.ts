import type { ChangeHistoryEntry, ChangeSubject } from '@shared/ostler-api'
import { i18n, t } from '@shared/i18n'
import { formatList } from '@shared/format'

/** A field or a task's part, as the person calls it: "due date", "comments". */
export function changeFieldLabel(field: string): string {
  const key = `views:undoHistory.fields.${field}`
  return i18n.exists(key) ? t(key) : t('views:undoHistory.fields.other')
}

/** "Changed task “Paint the hall”", "Deleted milestone “Launch”". */
export function describeSubject(subject: ChangeSubject): string {
  const kind = t(`views:undoHistory.kinds.${subject.kind}`)
  return subject.name
    ? t(`views:undoHistory.describe.${subject.action}`, { kind, name: subject.name })
    : t(`views:undoHistory.describe.${subject.action}Unnamed`, { kind })
}

/** What the step did, in one line: its one subject, or how many things it changed. */
function describeChange(entry: ChangeHistoryEntry): string {
  if (entry.subjectCount === 1 && entry.subjects[0]) return describeSubject(entry.subjects[0])
  const actions = new Set(entry.subjects.map((subject) => subject.action))
  const count = entry.subjectCount
  if (actions.size === 1 && actions.has('added'))
    return t('views:undoHistory.describe.severalAdded', { count })
  if (actions.size === 1 && actions.has('removed'))
    return t('views:undoHistory.describe.severalRemoved', { count })
  return t('views:undoHistory.describe.several', { count })
}

/** A step as the history and the toolbar name it; an undo reads "Undid: …". */
export function describeEntry(entry: ChangeHistoryEntry): string {
  const step = describeChange(entry)
  if (entry.kind === 'undo') return t('views:undoHistory.describe.undid', { step })
  if (entry.kind === 'redo') return t('views:undoHistory.describe.redid', { step })
  return step
}

/** The step itself, without "Undid:": what a redo puts back or an undo takes out. */
export function describeStep(entry: ChangeHistoryEntry): string {
  return describeChange(entry)
}

/**
 * The line under a step: the fields a single change touched ("Title, due
 * date"), or the things a larger step changed.
 */
export function describeEntryDetail(entry: ChangeHistoryEntry): string | null {
  if (entry.subjectCount === 1) {
    const fields = [...new Set((entry.subjects[0]?.fields ?? []).map(changeFieldLabel))]
    if (fields.length === 0) return null
    const text = formatList(fields)
    return text.charAt(0).toLocaleUpperCase() + text.slice(1)
  }
  const shown = entry.subjects.slice(0, 3).map(describeSubject)
  const more = entry.subjectCount - shown.length
  if (more > 0) shown.push(t('views:undoHistory.entry.andMore', { count: more }))
  return shown.join(' · ')
}
