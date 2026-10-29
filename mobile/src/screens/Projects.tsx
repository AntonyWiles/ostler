import { useMemo } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { projectColor, projectName } from '../data/project-display'
import { projects, type QueryDb } from '../data/queries'
import { RADIUS, SPACE, useTheme } from '../theme'

interface Props {
  db: QueryDb
  /** Bumped by the app whenever a pull changed the database. */
  version: number
  onOpenProject: (projectId: string) => void
}

/** The projects on this phone: each one's colour and name, and how many tasks are open and done. */
export function Projects({ db, version, onOpenProject }: Props) {
  const theme = useTheme()
  // `version` changes when a pull changed the database; reading it re-runs the query.
  const list = useMemo(() => (version >= 0 ? projects(db) : []), [db, version])
  if (list.length === 0) {
    return <Text style={[styles.empty, { color: theme.textMuted }]}>{t('mobile:projects.empty')}</Text>
  }
  return (
    <FlatList
      accessibilityLabel={t('mobile:projects.list')}
      data={list}
      keyExtractor={(project) => project.id}
      contentContainerStyle={styles.list}
      renderItem={({ item }) => {
        const name = projectName(item)
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobile:projects.rowLabel', {
              name,
              open: item.openCount,
              done: item.doneCount
            })}
            onPress={() => onOpenProject(item.id)}
            style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.swatch, { backgroundColor: projectColor(item) }]} />
            <View style={styles.text}>
              <Text style={[styles.name, { color: theme.text }]}>{name}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {t('mobile:projects.counts', { open: item.openCount, done: item.doneCount })}
              </Text>
            </View>
          </Pressable>
        )
      }}
    />
  )
}

const styles = StyleSheet.create({
  list: { padding: SPACE.large },
  empty: { padding: SPACE.large, fontSize: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.medium,
    padding: SPACE.medium,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS,
    marginBottom: SPACE.small,
    minHeight: 56
  },
  swatch: { width: 14, height: 14, borderRadius: 4 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '600' },
  meta: { fontSize: 13 }
})
