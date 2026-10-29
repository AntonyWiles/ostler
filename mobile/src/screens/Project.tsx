import { useMemo, useState } from 'react'
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { formatIsoDateShort } from '@shared/dates'
import { TASK_STATUSES, taskStatusLabel } from '@shared/task-labels'
import { projectColor, projectName } from '../data/project-display'
import { addTask, type EditDb } from '../data/edits'
import { projectOverview, tasksByStatus, type QueryDb } from '../data/queries'
import { RADIUS, SPACE, statusColor, useTheme, type Theme } from '../theme'
import { Chip, editErrorText, editStyles, TextSender } from './EditBits'
import { TaskRow } from './TaskRow'

interface Props {
  db: QueryDb & EditDb
  projectId: string
  version: number
  onBack: () => void
  onOpenTask: (taskId: string) => void
  /** Called after a task is added, so the change is pushed and the screens re-read. */
  onEdited: () => void
}

function Figure({
  label,
  value,
  theme,
  warn
}: {
  label: string
  value: number
  theme: Theme
  warn?: boolean
}) {
  return (
    <View
      accessible
      accessibilityLabel={t('mobile:project.figure', { label, value })}
      style={[styles.figure, { backgroundColor: theme.surface, borderColor: theme.border }]}
    >
      <Text style={[styles.figureValue, { color: warn && value > 0 ? theme.danger : theme.text }]}>
        {value}
      </Text>
      <Text style={[styles.figureLabel, { color: theme.textMuted }]}>{label}</Text>
    </View>
  )
}

/** One project: the Overview's figures, then its tasks grouped by status. Read only. */
export function Project({ db, projectId, version, onBack, onOpenTask, onEdited }: Props) {
  const theme = useTheme()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const data = useMemo(
    () =>
      version >= 0
        ? { overview: projectOverview(db, projectId), groups: tasksByStatus(db, projectId) }
        : null,
    [db, projectId, version]
  )
  const sections = useMemo(
    () =>
      TASK_STATUSES.map((status) => ({ status, data: data?.groups[status] ?? [] })).filter(
        (section) => section.data.length > 0
      ),
    [data]
  )
  const reference = { id: projectId, name: null, color: null }
  const overview = data?.overview
  const milestone = overview?.nextMilestone ?? null
  return (
    <SectionList
      sections={sections}
      keyExtractor={(task) => task.id}
      contentContainerStyle={styles.list}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobile:project.back')}
            onPress={onBack}
            style={styles.back}
          >
            <Text style={[styles.backText, { color: theme.accent }]}>
              {t('mobile:nav.projects')}
            </Text>
          </Pressable>
          <View style={styles.titleRow}>
            <View style={[styles.swatch, { backgroundColor: projectColor(reference) }]} />
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              {projectName(reference)}
            </Text>
          </View>
          {overview !== undefined && (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.heading, { color: theme.textSecondary }]}
              >
                {t('mobile:project.status')}
              </Text>
              <View style={styles.figures}>
                <Figure
                  label={t('mobile:project.open')}
                  value={overview.keyNumbers.open}
                  theme={theme}
                />
                <Figure
                  label={t('mobile:project.done')}
                  value={overview.keyNumbers.doneInRange}
                  theme={theme}
                />
                <Figure
                  label={t('mobile:project.overdue')}
                  value={overview.keyNumbers.overdueNow}
                  theme={theme}
                  warn
                />
                <Figure
                  label={t('mobile:project.dueSoon')}
                  value={overview.keyNumbers.dueNext7Days}
                  theme={theme}
                />
              </View>
              <Text style={[styles.milestone, { color: theme.textSecondary }]}>
                {milestone === null
                  ? t('mobile:project.noMilestone')
                  : t('mobile:project.nextMilestone', {
                      name: milestone.name,
                      date: formatIsoDateShort(milestone.targetDate)
                    })}
              </Text>
            </>
          )}
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.textSecondary }]}>
            {t('mobile:project.tasks')}
          </Text>
          <View style={editStyles.row}>
            <Chip
              label={t('mobile:edit.addTask')}
              theme={theme}
              onPress={() => {
                setError(null)
                setAdding(!adding)
              }}
            />
          </View>
          {error !== null && (
            <Text
              accessibilityRole="alert"
              style={[editStyles.error, { color: theme.danger, backgroundColor: theme.dangerSubtle }]}
            >
              {error}
            </Text>
          )}
          {adding && (
            <TextSender
              theme={theme}
              placeholder={t('mobile:edit.newTaskLabel')}
              button={t('mobile:edit.add')}
              onSend={(text) => {
                try {
                  addTask(db, projectId, text)
                } catch (failure) {
                  setError(editErrorText(failure))
                  throw failure
                }
                setError(null)
                setAdding(false)
                onEdited()
              }}
            />
          )}
        </View>
      }
      ListEmptyComponent={
        <Text style={[styles.empty, { color: theme.textMuted }]}>{t('mobile:project.noTasks')}</Text>
      }
      renderSectionHeader={({ section }) => {
        const heading = t('mobile:project.groupHeading', {
          status: taskStatusLabel(section.status),
          count: section.data.length
        })
        return (
          <View style={styles.sectionHeader}>
            <View
              style={[styles.sectionDot, { backgroundColor: statusColor(theme, section.status) }]}
            />
            <Text
              accessibilityRole="header"
              accessibilityLabel={heading}
              style={[styles.sectionTitle, { color: theme.text }]}
            >
              {heading}
            </Text>
          </View>
        )
      }}
      renderItem={({ item }) => (
        <TaskRow task={item} theme={theme} onPress={() => onOpenTask(item.id)} />
      )}
    />
  )
}

const styles = StyleSheet.create({
  list: { padding: SPACE.large },
  header: { gap: SPACE.small, marginBottom: SPACE.small },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.medium },
  swatch: { width: 16, height: 16, borderRadius: 4 },
  title: { fontSize: 24, fontWeight: '700', flex: 1 },
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', marginTop: SPACE.medium },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.small },
  figure: {
    flexGrow: 1,
    flexBasis: '45%',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS,
    padding: SPACE.medium
  },
  figureValue: { fontSize: 28, fontWeight: '700' },
  figureLabel: { fontSize: 13 },
  milestone: { fontSize: 14 },
  empty: { fontSize: 16 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.small,
    marginVertical: SPACE.small
  },
  sectionDot: { width: 10, height: 10, borderRadius: 5 },
  sectionTitle: { fontSize: 15, fontWeight: '600' }
})
