import { useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { formatIsoDateShort } from '@shared/dates'
import { taskPriorityLabel, taskStatusLabel } from '@shared/task-labels'
import { projectName } from '../data/project-display'
import { task as readTask, type QueryDb } from '../data/queries'
import { RADIUS, SPACE, statusColor, useTheme } from '../theme'

interface Props {
  db: QueryDb
  taskId: string
  version: number
  onBack: () => void
}

/** One task's details. Read only: editing arrives with the next step of the phone app. */
export function TaskDetail({ db, taskId, version, onBack }: Props) {
  const theme = useTheme()
  const task = useMemo(() => (version >= 0 ? readTask(db, taskId) : null), [db, taskId, version])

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
            <View
              key={`${index}:${line.text}`}
              accessible
              accessibilityLabel={`${line.text}, ${
                line.checked ? t('mobile:task.checked') : t('mobile:task.unchecked')
              }`}
              style={styles.checkRow}
            >
              <Text style={[styles.box, { color: line.checked ? theme.success : theme.textMuted }]}>
                {line.checked ? '☑' : '☐'}
              </Text>
              <Text style={[styles.body, styles.checkText, { color: theme.text }]}>
                {line.text}
              </Text>
            </View>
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
      <Text style={[styles.note, { color: theme.textMuted }]}>{t('mobile:task.readOnly')}</Text>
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
  note: { fontSize: 13, marginTop: SPACE.large }
})
