import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { BRAND } from '../../../src/shared/brand'
import { findInvite } from '../../../src/shared/deep-link'
import { t } from '@shared/i18n/index'
import { joinErrorKey, type PhoneSync, type SharedProject } from '../sync/phone-sync'
import { projectNameOf, rememberProjectColor, rememberProjectName } from '../sync/project-names'

const STATUS_KEY = {
  'catching-up': 'mobile:join.status.catchingUp',
  'up-to-date': 'mobile:join.status.upToDate',
  problems: 'mobile:join.status.problems',
  'cannot-reach-drive': 'mobile:join.status.cannotReach'
} as const

interface Props {
  /** Null until the person has signed in (the sync loop is made after sign-in). */
  sync: PhoneSync | null
  /** Bumped by the app whenever a share's state or data changed. */
  version: number
  /** An invite that arrived as a link; joined as soon as the sync loop exists. */
  invite: string | null
  onInviteUsed: () => void
  onBack: () => void
}

/** Join a shared project from a pasted invite or an opened invite link, and list the joined ones. */
export function Join({ sync, version, invite, onInviteUsed, onBack }: Props) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ good: boolean; message: string } | null>(null)
  const [shares, setShares] = useState<SharedProject[]>([])
  const joining = useRef(false)

  const reload = useCallback(() => setShares(sync ? sync.shares() : []), [sync])
  useEffect(reload, [reload, version])

  const joinWith = useCallback(
    async (raw: string) => {
      if (!sync || joining.current) return
      const found = findInvite(raw, BRAND.urlScheme)
      if (found === null) {
        setNotice({ good: false, message: t('mobile:join.errors.notAnInvite') })
        return
      }
      joining.current = true
      setBusy(true)
      setNotice(null)
      try {
        const result = await sync.join(found)
        const name = result.project?.name ?? t('mobile:join.unnamedProject')
        rememberProjectName(result.projectId, name)
        rememberProjectColor(result.projectId, result.project?.color)
        setText('')
        setNotice({ good: true, message: t('mobile:join.joined', { name }) })
      } catch (error) {
        setNotice({ good: false, message: t(joinErrorKey(error)) })
      } finally {
        joining.current = false
        setBusy(false)
        reload()
      }
    },
    [sync, reload]
  )

  // A link opened on the phone: paste it for the person and join at once.
  useEffect(() => {
    if (invite === null || !sync) return
    setText(invite)
    onInviteUsed()
    void joinWith(invite)
  }, [invite, sync, joinWith, onInviteUsed])

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.link}>
        <Text style={styles.linkText}>{t('mobile:settings.back')}</Text>
      </Pressable>
      <Text style={styles.title}>{t('mobile:join.title')}</Text>

      {sync === null ? (
        <Text style={styles.bad}>{t('mobile:join.signInFirst')}</Text>
      ) : (
        <View style={styles.block}>
          <Text style={styles.line}>{t('mobile:join.intro')}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('mobile:join.pastePlaceholder')}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy || text.trim() === ''}
            onPress={() => void joinWith(text)}
            style={[styles.button, (busy || text.trim() === '') && styles.disabled]}
          >
            <Text style={styles.buttonText}>
              {busy ? t('mobile:join.joining') : t('mobile:join.button')}
            </Text>
          </Pressable>
          {busy && <ActivityIndicator />}
        </View>
      )}
      {notice !== null && (
        <Text style={notice.good ? styles.good : styles.bad}>{notice.message}</Text>
      )}

      <Text style={styles.heading}>{t('mobile:join.projectsHeading')}</Text>
      {shares.length === 0 && <Text style={styles.line}>{t('mobile:join.noProjects')}</Text>}
      {shares.map((share) => (
        <View key={share.projectId} style={styles.card}>
          <Text style={styles.cardTitle}>
            {projectNameOf(share.projectId) ?? t('mobile:join.unnamedProject')}
          </Text>
          <Text style={styles.line}>{t('mobile:join.tasks', { count: share.taskCount })}</Text>
          <Text style={styles.line}>{t(STATUS_KEY[share.status])}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void sync?.syncNow(share.projectId).then(reload)}
            style={styles.link}
          >
            <Text style={styles.linkText}>{t('mobile:join.syncNow')}</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 56, gap: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '600', marginTop: 8 },
  block: { gap: 8 },
  line: { fontSize: 16 },
  link: { alignSelf: 'flex-start', paddingVertical: 4 },
  linkText: { fontSize: 16, color: '#1d4ed8' },
  input: {
    minHeight: 96,
    borderWidth: 1,
    borderColor: '#9ca3af',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    textAlignVertical: 'top'
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  card: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 12, gap: 4 },
  cardTitle: { fontSize: 18, fontWeight: '600' },
  good: { fontSize: 16, color: '#15803d' },
  bad: { fontSize: 16, color: '#b42318' }
})
