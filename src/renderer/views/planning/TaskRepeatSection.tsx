import { useEffect, useState } from 'react'
import type { PlanningRecurrence, PlanningReminder, PlanningWorkItem } from '@shared/nexus-api'
import { isIsoDate, isoWeekday, todayIsoDate } from '@shared/dates'
import { describeRecurrence, type RecurrenceRule, type RecurrenceUnit } from '@shared/recurrence'
import { isClockTime, localInstant } from '@shared/reminder-settings'
import {
  Button,
  Checkbox,
  DateField,
  Dialog,
  IconButton,
  InlineAlert,
  NumberField,
  Radio,
  RadioGroup,
  Select,
  TextField,
  useToast
} from '../../ui'
import { Bell, Icon, Plus, Repeat, X } from '../../ui/icons'
import { TaskDrawerSection } from './TaskDrawerSection'

/**
 * The drawer's Repeat and Reminders (P5.6). Both apply at once, like a
 * checklist tick, rather than waiting for Save: they are their own records,
 * not fields of the task.
 */
export function TaskRepeatSection({ item }: { item: PlanningWorkItem }) {
  const { toast } = useToast()
  const [recurrence, setRecurrence] = useState<PlanningRecurrence | null>(null)
  const [reminders, setReminders] = useState<PlanningReminder[]>([])
  const [editingRepeat, setEditingRepeat] = useState(false)
  const [addingReminder, setAddingReminder] = useState(false)

  const load = async () => {
    const [repeat, pending] = await Promise.all([
      window.nexusAPI.getPlanningRecurrence(item.id),
      window.nexusAPI.getPlanningReminders(item.id)
    ])
    if (repeat.ok) setRecurrence(repeat.value)
    if (pending.ok) setReminders(pending.value)
  }

  // Again after every save: a new due date re-plans the due reminders.
  useEffect(() => {
    void load()
  }, [item.id, item.updatedAt, item.targetDate, item.status])

  const removeReminder = async (reminder: PlanningReminder) => {
    const result = await window.nexusAPI.deletePlanningReminder(item.id, reminder.id)
    if (!result.ok)
      toast({ title: "Couldn't remove the reminder", body: result.error, tone: 'danger' })
    void load()
  }

  const finished = item.status === 'done' || Boolean(item.archivedAt) || Boolean(item.deletedAt)

  return (
    <>
      <TaskDrawerSection
        title="Repeat"
        description="When you mark this task done, the next one is created with the same title, description, priority, labels, assignee, estimate, checklist (unticked) and milestone. Dependencies, agent links, subtasks, comments and attachments are not copied."
        actions={
          <Button size="sm" variant="ghost" icon={Repeat} onClick={() => setEditingRepeat(true)}>
            {recurrence ? 'Change…' : 'Repeat…'}
          </Button>
        }
      >
        <p className="task-drawer__muted">
          {recurrence ? repeatSummary(recurrence) : 'Does not repeat.'}
        </p>
      </TaskDrawerSection>

      <TaskDrawerSection
        title="Reminders"
        description="Reminders arrive as a Windows notification and in your Inbox, while Nexus is running."
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            disabled={finished}
            title={finished ? 'A finished task has no reminders' : undefined}
            onClick={() => setAddingReminder(true)}
          >
            Remind me…
          </Button>
        }
      >
        {reminders.length === 0 ? (
          <p className="task-drawer__muted">
            {item.targetDate && !finished
              ? 'No reminders to come. Due-date reminders follow Settings › Notifications.'
              : 'No reminders.'}
          </p>
        ) : (
          <ul className="task-reminders">
            {reminders.map((reminder) => (
              <li key={reminder.id} className="task-reminders__row">
                <Icon icon={Bell} />
                <span>
                  {new Date(reminder.remindAt).toLocaleString(undefined, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit'
                  })}
                </span>
                <span className="task-drawer__muted">
                  {reminder.kind === 'due' ? 'Due-date reminder' : 'Your reminder'}
                </span>
                {reminder.kind === 'custom' && (
                  <IconButton
                    size="sm"
                    label="Remove this reminder"
                    icon={X}
                    onClick={() => void removeReminder(reminder)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </TaskDrawerSection>

      {editingRepeat && (
        <RepeatDialog
          item={item}
          current={recurrence}
          onClose={() => setEditingRepeat(false)}
          onSaved={(next) => {
            setRecurrence(next)
            setEditingRepeat(false)
          }}
        />
      )}
      {addingReminder && (
        <ReminderDialog
          item={item}
          onClose={() => setAddingReminder(false)}
          onAdded={() => {
            setAddingReminder(false)
            void load()
          }}
        />
      )}
    </>
  )
}

/** "Weekly on Mon and Thu, 3 more times", "Daily, until 31 Dec". */
export function repeatSummary(
  recurrence: Pick<PlanningRecurrence, 'rule' | 'endsOn' | 'remaining'>
): string {
  const head = describeRecurrence(recurrence.rule)
  if (recurrence.endsOn) {
    const [y, m, d] = recurrence.endsOn.split('-').map(Number)
    const until = new Date(y, m - 1, d).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    })
    return `${head}, until ${until}`
  }
  if (recurrence.remaining !== null)
    return recurrence.remaining === 1
      ? `${head}, 1 more time`
      : `${head}, ${recurrence.remaining} more times`
  return head
}

type Preset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom'

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Every weekday (Monday to Friday)' },
  { value: 'weekly', label: 'Weekly, on chosen days' },
  { value: 'monthly', label: 'Monthly, on a day of the month' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Every…' }
]

const UNITS: { value: RecurrenceUnit; label: string }[] = [
  { value: 'day', label: 'days' },
  { value: 'week', label: 'weeks' },
  { value: 'month', label: 'months' },
  { value: 'year', label: 'years' }
]

/** Monday first: how the week reads in most of the world. */
const WEEK = [1, 2, 3, 4, 5, 6, 0]

function weekdayName(day: number): string {
  return new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(2026, 9, 4 + day))
}

function presetOf(rule: RecurrenceRule | undefined): Preset {
  if (!rule) return 'none'
  if (rule.interval !== 1) return 'custom'
  if (rule.every === 'day') return 'daily'
  if (rule.every === 'week') return rule.weekdays?.join(',') === '1,2,3,4,5' ? 'weekdays' : 'weekly'
  if (rule.every === 'month') return 'monthly'
  return 'yearly'
}

function RepeatDialog({
  item,
  current,
  onClose,
  onSaved
}: {
  item: PlanningWorkItem
  current: PlanningRecurrence | null
  onClose: () => void
  onSaved: (next: PlanningRecurrence | null) => void
}) {
  const anchor = item.targetDate && isIsoDate(item.targetDate) ? item.targetDate : todayIsoDate()
  const anchorDay = Number(anchor.slice(8, 10))
  const [preset, setPreset] = useState<Preset>(
    presetOf(current?.rule) === 'none' ? 'weekly' : presetOf(current?.rule)
  )
  const [weekdays, setWeekdays] = useState<number[]>(current?.rule.weekdays ?? [isoWeekday(anchor)])
  const [monthDay, setMonthDay] = useState<number | null>(current?.rule.monthDay ?? anchorDay)
  const [interval, setEvery] = useState<number | null>(current?.rule.interval ?? 2)
  const [unit, setUnit] = useState<RecurrenceUnit>(current?.rule.every ?? 'week')
  const [ends, setEnds] = useState<'never' | 'on' | 'after'>(
    current?.endsOn ? 'on' : current?.remaining !== null && current ? 'after' : 'never'
  )
  const [endsOn, setEndsOn] = useState(current?.endsOn ?? '')
  const [remaining, setRemaining] = useState<number | null>(current?.remaining ?? 5)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rule = (): RecurrenceRule | null => {
    switch (preset) {
      case 'none':
        return null
      case 'daily':
        return { every: 'day', interval: 1 }
      case 'weekdays':
        return { every: 'week', interval: 1, weekdays: [1, 2, 3, 4, 5] }
      case 'weekly':
        return { every: 'week', interval: 1, weekdays }
      case 'monthly':
        return { every: 'month', interval: 1, monthDay: monthDay ?? anchorDay }
      case 'yearly':
        return { every: 'year', interval: 1, monthDay: anchorDay }
      case 'custom':
        return {
          every: unit,
          interval: interval ?? 1,
          ...(unit === 'week' ? { weekdays } : {}),
          ...(unit === 'month' ? { monthDay: monthDay ?? anchorDay } : {})
        }
    }
  }

  const save = async () => {
    const next = rule()
    if (next?.every === 'week' && next.weekdays?.length === 0) {
      setError('Choose at least one day.')
      return
    }
    if (next && ends === 'on' && !isIsoDate(endsOn)) {
      setError('Choose the day it ends.')
      return
    }
    setBusy(true)
    const result = await window.nexusAPI.setPlanningRecurrence(
      item.id,
      next
        ? {
            rule: next,
            endsOn: ends === 'on' ? endsOn : null,
            remaining: ends === 'after' ? (remaining ?? 0) : null
          }
        : null
    )
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onSaved(result.value)
  }

  const showWeekdays = preset === 'weekly' || (preset === 'custom' && unit === 'week')
  const showMonthDay = preset === 'monthly' || (preset === 'custom' && unit === 'month')

  return (
    <Dialog
      open
      onClose={onClose}
      title="Repeat"
      description={
        item.targetDate
          ? 'The next task is due on the first repeat date after this one’s due date that is today or later.'
          : 'This task has no due date, so the next one counts from the day you finish it.'
      }
      footer={
        <>
          {current && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setPreset('none')
                void (async () => {
                  setBusy(true)
                  const result = await window.nexusAPI.setPlanningRecurrence(item.id, null)
                  setBusy(false)
                  if (result.ok) onSaved(null)
                  else setError(result.error)
                })()
              }}
            >
              Stop repeating
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={busy} onClick={() => void save()}>
            Save repeat
          </Button>
        </>
      }
    >
      <div className="task-repeat">
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <Select
          label="Repeats"
          value={preset}
          onChange={(event) => setPreset(event.target.value as Preset)}
          options={PRESETS}
        />
        {preset === 'custom' && (
          <div className="task-repeat__every">
            <NumberField
              label="Every"
              min={1}
              max={99}
              step={1}
              value={interval}
              onChange={setEvery}
            />
            <Select
              label="Unit"
              value={unit}
              onChange={(event) => setUnit(event.target.value as RecurrenceUnit)}
              options={UNITS}
            />
          </div>
        )}
        {showWeekdays && (
          <fieldset className="task-repeat__days">
            <legend>On</legend>
            {WEEK.map((day) => (
              <Checkbox
                key={day}
                label={weekdayName(day)}
                checked={weekdays.includes(day)}
                onChange={(event) =>
                  setWeekdays((list) =>
                    event.target.checked ? [...list, day] : list.filter((entry) => entry !== day)
                  )
                }
              />
            ))}
          </fieldset>
        )}
        {showMonthDay && (
          <NumberField
            label="On day"
            hint="In a shorter month, the last day."
            min={1}
            max={31}
            step={1}
            value={monthDay}
            onChange={setMonthDay}
          />
        )}
        {preset !== 'none' && (
          <RadioGroup legend="Ends">
            <Radio
              name="repeat-ends"
              label="Never"
              checked={ends === 'never'}
              onChange={() => setEnds('never')}
            />
            <Radio
              name="repeat-ends"
              label="On a date"
              checked={ends === 'on'}
              onChange={() => setEnds('on')}
            />
            {ends === 'on' && (
              <DateField label="Last day" value={endsOn} onChange={setEndsOn} due={false} />
            )}
            <Radio
              name="repeat-ends"
              label="After a number of times"
              checked={ends === 'after'}
              onChange={() => setEnds('after')}
            />
            {ends === 'after' && (
              <NumberField
                label="More times"
                hint="How many more tasks after this one."
                min={0}
                max={999}
                step={1}
                value={remaining}
                onChange={setRemaining}
              />
            )}
          </RadioGroup>
        )}
      </div>
    </Dialog>
  )
}

function ReminderDialog({
  item,
  onClose,
  onAdded
}: {
  item: PlanningWorkItem
  onClose: () => void
  onAdded: () => void
}) {
  const [date, setDate] = useState(item.targetDate ?? todayIsoDate())
  const [time, setTime] = useState('09:00')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const add = async () => {
    if (!isIsoDate(date) || !isClockTime(time)) {
      setError('Choose a day and a time.')
      return
    }
    setBusy(true)
    const result = await window.nexusAPI.addPlanningReminder(item.id, localInstant(date, time))
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onAdded()
  }

  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title="Remind me"
      description={`About “${item.title}”.`}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={busy} onClick={() => void add()}>
            Add reminder
          </Button>
        </>
      }
    >
      <div className="task-repeat">
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <DateField label="Day" value={date} onChange={setDate} due={false} />
        <TextField
          label="Time"
          type="time"
          value={time}
          onChange={(event) => setTime(event.target.value)}
        />
      </div>
    </Dialog>
  )
}
