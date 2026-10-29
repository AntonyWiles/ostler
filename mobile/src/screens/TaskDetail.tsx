import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { formatIsoDateShort, shiftIsoDate } from '@shared/dates'
import { TASK_STATUSES, taskPriorityLabel, taskStatusLabel } from '@shared/task-labels'
import { projectName } from '../data/project-display'
import {
  addTaskComment,
  renameTask,
  setChecklistTick,
  setTaskAssignee,
  setTaskDueDate,
  setTaskStatus,
  type EditDb
} from '../data/edits'
import { assignablePeople, task as readTask, today, type QueryDb } from '../data/queries'
import { Chip, editErrorText, editStyles, TextSender } from './EditBits'
import { RADIUS, SPACE, statusColor, useTheme } from '../theme'

interface Props {
  db: QueryDb & EditDb
  taskId: string
  version: number
  onBack: () => void
  /** Called after every edit that was saved, so the change is pushed and the screens re-read. */
  onEdited: () => void
}

type Panel = 'title' | 'status' | 'assignee' | 'due' | null

/** One task's details, and the edits the phone offers: status, title, assignee, due date, ticks, comments. */
export function TaskDetail({ db, taskId, version, onBack, onEdited }: Props) {
  const theme = useTheme()
  const [panel, setPanel] = useState<Panel>(null)
  const [error, setError] = useState<string | null>(null)
  const task = useMemo(() => (version >= 0 ? readTask(db, taskId) : null), [db, taskId, version])

  const people = useMemo(
    () => (task !== null && panel === 'assignee' ? assignablePeople(db, task.projectId) : []),
    [db, task, panel]
  )
  /** Runs one edit; true when it was saved. A refusal (a Viewer, a bad date) is shown, not thrown. */
  const attempt = (edit: () => void): boolean => {
    try {
      edit()
    } catch (failure) {
      setError(editErrorText(failure))
      return false
    }
    setError(null)
    onEdited()
    return true
  }
  const toggle = (name: Exclude<Panel, null>) => {
    setError(null)
    setPanel(panel === name ? null : name)
  }
  const setDue = (date: string | null) => {
    if (task !== null && attempt(() => setTaskDueDate(db, task.id, date))) setPanel(null)
  }

  const back = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('mobile:task.back')}
      onPress={onBack}
      style={styles.back}
    >
      <Text style={[styles.backText, { color: theme.accent }]}>{t('mobile:task.back')}</Text>
    </Pressable>
  )
  if (task === null) {
    return (
      <View style={styles.container}>
        {back}
        <Text style={[styles.body, { color: theme.textMuted }]}>{t('mobile:task.notFound')}</Text>
      </View>
    )
  }

  const facts: [string, string | null][] = [
    [t('mobile:task.project'), projectName({ id: task.projectId, name: null })],
    [t('mobile:task.priority'), taskPriorityLabel(task.priority)],
    [t('mobile:task.assignee'), task.assigneeName],
    [t('mobile:task.milestone'), task.milestoneName],
    [t('mobile:task.start'), task.startDate === null ? null : formatIsoDateShort(task.startDate)],
    [t('mobile:task.due'), task.targetDate === null ? null : formatIsoDateShort(task.targetDate)],
    [t('mobile:task.estimate'), task.estimate === null ? null : String(task.estimate)],
    [t('mobile:task.labels'), task.labels.length === 0 ? null : task.labels.join(', ')]
  ]
  return (
    <ScrollView contentContainerStyle={styles.container}>
      {back}
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {task.title}
      </Text>
      <View style={styles.statusRow}>
        <View style={[styles.dot, { backgroundColor: statusColor(theme, task.status) }]} />
        <Text
          accessibilityLabel={`${t('mobile:task.status')}: ${taskStatusLabel(task.status)}`}
          style={[styles.status, { color: theme.text }]}
        >
          {taskStatusLabel(task.status)}
        </Text>
      </View>
      <View style={editStyles.row}>
        <Chip label={t('mobile:edit.rename')} theme={theme} onPress={() => toggle('title')} />
        <Chip
          label={t('mobile:edit.changeStatus')}
          theme={theme}
          onPress={() => toggle('status')}
        />
        <Chip
          label={t('mobile:edit.changeAssignee')}
          theme={theme}
          onPress={() => toggle('assignee')}
        />
        <Chip label={t('mobile:edit.changeDue')} theme={theme} onPress={() => toggle('due')} />
      </View>
      {error !== null && (
        <Text
          accessibilityRole="alert"
          style={[editStyles.error, { color: theme.danger, backgroundColor: theme.dangerSubtle }]}
        >
          {error}
        </Text>
      )}
      {panel === 'title' && (
        <TextSender
          theme={theme}
          placeholder={t('mobile:edit.titleLabel')}
          button={t('mobile:edit.save')}
          initial={task.title}
          onSend={(text) => {
            if (!attempt(() => renameTask(db, task.id, text))) throw new Error('refused')
            setPanel(null)
          }}
        />
      )}
      {panel === 'status' && (
        <View style={editStyles.row}>
          {TASK_STATUSES.map((status) => (
            <Chip
              key={status}
              label={taskStatusLabel(status)}
              theme={theme}
              selected={status === task.status}
              onPress={() => {
                if (status !== task.status && attempt(() => setTaskStatus(db, task.id, status)))
                  setPanel(null)
              }}
            />
          ))}
        </View>
      )}
      {panel === 'assignee' && (
        <View style={editStyles.row}>
          <Chip
            label={t('mobile:edit.nobody')}
            theme={theme}
            selected={task.assigneeId === null}
            onPress={() => {
              if (task.assigneeId !== null && attempt(() => setTaskAssignee(db, task.id, null)))
                setPanel(null)
            }}
          />
          {people.map((person) => (
            <Chip
              key={person.id}
              label={person.name}
              theme={theme}
              selected={person.id === task.assigneeId}
              onPress={() => {
                if (
                  person.id !== task.assigneeId &&
                  attempt(() => setTaskAssignee(db, task.id, person.id))
                )
                  setPanel(null)
              }}
            />
          ))}
        </View>
      )}
      {panel === 'due' && (
        <View style={styles.dueBox}>
          <View style={editStyles.row}>
            <Chip label={t('mobile:edit.today')} theme={theme} onPress={() => setDue(today())} />
            <Chip
              label={t('mobile:edit.tomorrow')}
              theme={theme}
              onPress={() => setDue(shiftIsoDate(today(), 1))}
            />
            <Chip
              label={t('mobile:edit.nextWeek')}
              theme={theme}
              onPress={() => setDue(shiftIsoDate(today(), 7))}
            />
            <Chip
              label={t('mobile:edit.clearDate')}
              theme={theme}
              onPress={() => setDue(null)}
            />
          </View>
          <TextSender
            theme={theme}
            placeholder={t('mobile:edit.dateLabel')}
            button={t('mobile:edit.save')}
            initial={task.targetDate ?? ''}
            onSend={(text) => {
              if (!attempt(() => setTaskDueDate(db, task.id, text.trim() === '' ? null : text.trim())))
                throw new Error('refused')
              setPanel(null)
            }}
          />
        </View>
      )}
      {task.archived && (
        <Text
          style={[styles.notice, { color: theme.warning, backgroundColor: theme.warningSubtle }]}
        >
          {t('mobile:task.archived')}
        </Text>
      )}
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {facts
          .filter((fact): fact is [string, string] => fact[1] !== null)
          .map(([label, value]) => (
            <View
              key={label}
              accessible
              accessibilityLabel={`${label}: ${value}`}
              style={styles.fact}
            >
              <Text style={[styles.factLabel, { color: theme.textMuted }]}>{label}</Text>
              <Text style={[styles.factValue, { color: theme.text }]}>{value}</Text>
            </View>
          ))}
      </View>

      <Text accessibilityRole="header" style={[styles.heading, { color: theme.textSecondary }]}>
        {t('mobile:task.description')}
      </Text>
      <Text style={[styles.body, { color: task.description ? theme.text : theme.textMuted }]}>
        {task.description || t('mobile:task.noDescription')}
      </Text>

      {task.checklist.length > 0 && (
        <>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.textSecondary }]}>
            {t('mobile:task.checklist')}
          </Text>
          {task.checklist.map((line, index) => (
            <Pressable
              key={`${index}:${line.text}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: line.checked }}
              accessibilityLabel={line.text}
              onPress={() => attempt(() => setChecklistTick(db, task.id, line.text, !line.checked))}
              style={styles.checkRow}
            >
              <Text style={[styles.box, { color: line.checked ? theme.success : theme.textMuted }]}>
                {line.checked ? '☑' : '☐'}
              </Text>
              <Text style={[styles.body, styles.checkText, { color: theme.text }]}>
                {line.text}
              </Text>
            </Pressable>
          ))}
        </>
      )}

      <Text accessibilityRole="header" style={[styles.heading, { color: theme.textSecondary }]}>
        {t('mobile:task.comments')}
      </Text>
      {task.comments.length === 0 && (
        <Text style={[styles.body, { color: theme.textMuted }]}>{t('mobile:task.noComments')}</Text>
      )}
      {task.comments.map((comment) => (
        <View
          key={comment.id}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          {comment.authorName !== null && (
            <Text style={[styles.factLabel, { color: theme.textMuted }]}>{comment.authorName}</Text>
          )}
          <Text style={[styles.body, { color: theme.text }]}>{comment.body}</Text>
        </View>
      ))}
      <TextSender
        theme={theme}
        placeholder={t('mobile:edit.commentLabel')}
        button={t('mobile:edit.post')}
        multiline
        onSend={(text) => {
          if (!attempt(() => void addTaskComment(db, task.id, text))) throw new Error('refused')
        }}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: SPACE.large, gap: SPACE.small },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 16 },
  title: { fontSize: 22, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.small },
  dot: { width: 10, height: 10, borderRadius: 5 },
  status: { fontSize: 15, fontWeight: '600' },
  notice: { padding: SPACE.small, borderRadius: RADIUS, fontSize: 14 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS,
    padding: SPACE.medium,
    gap: SPACE.small
  },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACE.medium },
  factLabel: { fontSize: 13 },
  factValue: { fontSize: 15, flexShrink: 1, textAlign: 'right' },
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', marginTop: SPACE.medium },
  body: { fontSize: 16 },
  checkRow: { flexDirection: 'row', gap: SPACE.small, alignItems: 'flex-start' },
  box: { fontSize: 18 },
  checkText: { flex: 1 },
  dueBox: { gap: SPACE.small }
})
