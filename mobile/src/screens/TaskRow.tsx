import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { formatIsoDateShort } from '@shared/dates'
import { taskStatusLabel } from '@shared/task-labels'
import type { TaskSummary } from '../data/queries'
import { RADIUS, SPACE, statusColor, type Theme } from '../theme'

interface Props {
  task: TaskSummary
  theme: Theme
  /** A line under the title, such as the project's name on My Day. */
  note?: string
  onPress: () => void
}

/** One task in a list: a status dot, the title and, when it has one, its due date. */
export function TaskRow({ task, theme, note, onPress }: Props) {
  const status = taskStatusLabel(task.status)
  const date = task.targetDate === null ? null : formatIsoDateShort(task.targetDate)
  const label =
    date === null
      ? t('mobile:project.taskLabel', { title: task.title, status })
      : t('mobile:project.taskLabelDue', { title: task.title, status, date })
  const done = task.status === 'done'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}
    >
      <View style={[styles.dot, { backgroundColor: statusColor(theme, task.status) }]} />
      <View style={styles.text}>
        <Text
          style={[
            styles.title,
            { color: done ? theme.textMuted : theme.text },
            done && styles.struck
          ]}
        >
          {task.title}
        </Text>
        {note !== undefined && (
          <Text style={[styles.meta, { color: theme.textMuted }]}>{note}</Text>
        )}
        {date !== null && (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            {t('mobile:project.due', { date })}
          </Text>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE.medium,
    padding: SPACE.medium,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS,
    marginBottom: SPACE.small,
    minHeight: 48
  },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16 },
  struck: { textDecorationLine: 'line-through' },
  meta: { fontSize: 13 }
})
