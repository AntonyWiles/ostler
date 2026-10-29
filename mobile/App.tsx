import { useCallback, useEffect, useRef, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import {
  AppState,
  BackHandler,
  Linking,
  Pressable,
  StatusBar as NativeStatusBar,
  StyleSheet,
  Text,
  View
} from 'react-native'
import { Join } from './src/screens/Join'
import { Pairing } from './src/screens/Pairing'
import { MyDay } from './src/screens/MyDay'
import { Project } from './src/screens/Project'
import { Projects } from './src/screens/Projects'
import { Settings } from './src/screens/Settings'
import { TaskDetail } from './src/screens/TaskDetail'
import { useTheme } from './src/theme'
import { BRAND } from '../src/shared/brand'
import { findInvite } from '../src/shared/deep-link'
import { t } from '@shared/i18n/index'
import {
  LATEST_SCHEMA_VERSION,
  migrate,
  openDatabase,
  readSchemaVersion,
  type OstlerDatabase
} from './src/db/database'
import { currentAccount } from './src/google/account'
import type { PhonePairing } from './src/sync/phone-pairing'
import type { PhoneSync } from './src/sync/phone-sync'
import { createPhoneSync } from './src/sync/phone-sync-runtime'

interface Check {
  fileVersion: number
  latestVersion: number
  migratedFrom: number
}

/** Brings the open database up to date with the desktop's migrations and reports versions. */
function checkDatabase(db: OstlerDatabase): Check {
  const { from } = migrate(db)
  return {
    fileVersion: readSchemaVersion(db),
    latestVersion: LATEST_SCHEMA_VERSION,
    migratedFrom: from
  }
}

export default function App() {
  const [check, setCheck] = useState<Check | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const theme = useTheme()
  const [screen, setScreen] = useState<
    'home' | 'settings' | 'join' | 'pairing' | 'project' | 'task'
  >('home')
  const [tab, setTab] = useState<'projects' | 'myDay'>('projects')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  // Where Back from a task goes: the project it was opened from, or the home lists.
  const [taskFrom, setTaskFrom] = useState<'project' | 'home'>('home')
  const [db, setDb] = useState<OstlerDatabase | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [sync, setSync] = useState<PhoneSync | null>(null)
  const [pairing, setPairing] = useState<PhonePairing | null>(null)
  const [version, setVersion] = useState(0)
  const [pendingInvite, setPendingInvite] = useState<string | null>(null)
  const dbRef = useRef<OstlerDatabase | null>(null)

  // The database stays open for the life of the app: the sync loop writes to it. It is never
  // closed here: a fast refresh re-runs effects, and the other effects still hold this handle.
  useEffect(() => {
    try {
      const opened = dbRef.current ?? openDatabase()
      dbRef.current = opened
      const result = checkDatabase(opened)
      setDb(opened)
      console.log(
        `OSTLER07 schema file=${result.fileVersion} latest=${result.latestVersion} from=${result.migratedFrom}`
      )
      setCheck(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(`OSTLER07 FAIL ${message}`)
      setFailure(message)
    }
  }, [])

  // Whether Google still holds this phone's sign-in; asked again whenever the person leaves Settings.
  useEffect(() => {
    if (screen === 'settings') return
    let alive = true
    void currentAccount().then((account) => {
      if (alive) setSignedIn(account !== null)
    })
    return () => {
      alive = false
    }
  }, [screen])

  // The sync loop exists while signed in, and runs only while the app is in the foreground.
  useEffect(() => {
    if (db === null || !signedIn) return
    const { sync: created, pairing: pairingCreated } = createPhoneSync(db, () =>
      setVersion((n) => n + 1)
    )
    setSync(created)
    setPairing(pairingCreated)
    if (AppState.currentState === 'active') created.start()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') created.start()
      else void created.stop()
    })
    return () => {
      subscription.remove()
      setSync(null)
      setPairing(null)
      pairingCreated.cancel()
      void created.dispose()
    }
  }, [db, signedIn])

  // An invite link (`<scheme>://join/<invite>`) opens the Join screen and joins.
  const openLink = useCallback((url: string | null | undefined) => {
    const invite = url == null ? null : findInvite(url, BRAND.urlScheme)
    if (invite === null) return
    setPendingInvite(invite)
    setScreen('join')
  }, [])
  useEffect(() => {
    void Linking.getInitialURL().then(openLink)
    const subscription = Linking.addEventListener('url', ({ url }) => openLink(url))
    return () => subscription.remove()
  }, [openLink])
  const inviteUsed = useCallback(() => setPendingInvite(null), [])

  const goBack = useCallback(() => {
    if (screen === 'task') setScreen(taskFrom)
    else setScreen('home')
  }, [screen, taskFrom])
  // The phone's Back button steps out of a screen instead of closing the app.
  useEffect(() => {
    if (screen === 'home') return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack()
      return true
    })
    return () => subscription.remove()
  }, [screen, goBack])

  // An edit made on this phone: push it to Drive soon, and re-read what the screens show.
  const edited = useCallback(() => {
    sync?.noteLocalWrite()
    setVersion((n) => n + 1)
  }, [sync])

  const openProject = useCallback((id: string) => {
    setProjectId(id)
    setScreen('project')
  }, [])
  const openTask = useCallback((id: string, from: 'project' | 'home') => {
    setTaskId(id)
    setTaskFrom(from)
    setScreen('task')
  }, [])

  // The screens that read the database wait for it, then show the page's content.
  const padded = [
    styles.page,
    { backgroundColor: theme.bg, paddingTop: NativeStatusBar.currentHeight ?? 0 }
  ]
  if (screen === 'settings') return <Settings onBack={() => setScreen('home')} />
  if (screen === 'pairing') return <Pairing pairing={pairing} onBack={() => setScreen('home')} />
  if (screen === 'join') {
    return (
      <Join
        sync={sync}
        version={version}
        invite={pendingInvite}
        onInviteUsed={inviteUsed}
        onBack={() => setScreen('home')}
      />
    )
  }
  if (screen === 'project' && db !== null && projectId !== null) {
    return (
      <View style={padded}>
        <Project
          db={db}
          projectId={projectId}
          version={version}
          onBack={() => setScreen('home')}
          onOpenTask={(id) => openTask(id, 'project')}
          onEdited={edited}
        />
        <StatusBar style="auto" />
      </View>
    )
  }
  if (screen === 'task' && db !== null && taskId !== null) {
    return (
      <View style={padded}>
        <TaskDetail db={db} taskId={taskId} version={version} onBack={goBack} onEdited={edited} />
        <StatusBar style="auto" />
      </View>
    )
  }

  const matches = check !== null && check.fileVersion === check.latestVersion

  return (
    <View style={padded}>
      <View style={[styles.tabs, { borderColor: theme.border }]} accessibilityRole="tablist">
        {(['projects', 'myDay'] as const).map((name) => {
          const label = name === 'projects' ? t('mobile:nav.projects') : t('mobile:nav.myDay')
          const selected = tab === name
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setTab(name)}
              style={[styles.tab, selected && { borderBottomColor: theme.accent }]}
            >
              <Text
                style={[styles.tabText, { color: selected ? theme.accent : theme.textSecondary }]}
              >
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <View style={styles.content}>
        {db !== null && tab === 'projects' && (
          <Projects db={db} version={version} onOpenProject={openProject} />
        )}
        {db !== null && tab === 'myDay' && (
          <MyDay db={db} version={version} onOpenTask={(id) => openTask(id, 'home')} />
        )}
        {db === null && failure === null && (
          <Text style={[styles.line, { color: theme.textMuted }]}>Setting up the database…</Text>
        )}
        {failure !== null && (
          <Text style={styles.bad}>The database could not be set up: {failure}</Text>
        )}
      </View>
      <View style={[styles.footer, { borderColor: theme.border }]}>
        {check !== null && (
          <Text style={[styles.small, { color: matches ? theme.success : theme.danger }]}>
            Database schema {check.fileVersion} of {check.latestVersion}
          </Text>
        )}
        <View style={styles.links}>
          <Pressable accessibilityRole="button" onPress={() => setScreen('settings')}>
            <Text style={[styles.link, { color: theme.accent }]}>{t('mobile:settings.open')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setScreen('join')}>
            <Text style={[styles.link, { color: theme.accent }]}>{t('mobile:join.open')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setScreen('pairing')}>
            <Text style={[styles.link, { color: theme.accent }]}>{t('mobile:pairing.open')}</Text>
          </Pressable>
        </View>
      </View>
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { flex: 1 },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent'
  },
  tabText: { fontSize: 16, fontWeight: '600' },
  footer: { padding: 12, gap: 4, borderTopWidth: StyleSheet.hairlineWidth },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  link: { fontSize: 15, minHeight: 36, paddingVertical: 6 },
  line: { fontSize: 16, padding: 16 },
  small: { fontSize: 12 },
  bad: { fontSize: 16, fontWeight: '600', color: '#b42318', padding: 16 }
})
