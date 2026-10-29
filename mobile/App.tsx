import { useCallback, useEffect, useRef, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { Join } from './src/screens/Join'
import { Pairing } from './src/screens/Pairing'
import { Settings } from './src/screens/Settings'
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
  const [screen, setScreen] = useState<'home' | 'settings' | 'join' | 'pairing'>('home')
  const [db, setDb] = useState<OstlerDatabase | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [sync, setSync] = useState<PhoneSync | null>(null)
  const [pairing, setPairing] = useState<PhonePairing | null>(null)
  const [version, setVersion] = useState(0)
  const [pendingInvite, setPendingInvite] = useState<string | null>(null)
  const dbRef = useRef<OstlerDatabase | null>(null)

  // The database stays open for the life of the app: the sync loop writes to it.
  useEffect(() => {
    try {
      const opened = openDatabase()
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
    return () => {
      dbRef.current?.close()
      dbRef.current = null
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

  const matches = check !== null && check.fileVersion === check.latestVersion

  return (
    <View style={styles.container}>
      {failure !== null && (
        <Text style={styles.bad}>The database could not be set up: {failure}</Text>
      )}
      {check !== null && (
        <>
          <Text style={styles.line}>Database schema version: {check.fileVersion}</Text>
          <Text style={styles.line}>Latest known version: {check.latestVersion}</Text>
          <Text style={matches ? styles.good : styles.bad}>
            {matches ? 'Versions match' : 'Versions differ'}
          </Text>
        </>
      )}
      {check === null && failure === null && (
        <Text style={styles.line}>Setting up the database…</Text>
      )}
      <Pressable accessibilityRole="button" onPress={() => setScreen('settings')}>
        <Text style={styles.link}>{t('mobile:settings.open')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setScreen('join')}>
        <Text style={styles.link}>{t('mobile:join.open')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setScreen('pairing')}>
        <Text style={styles.link}>{t('mobile:pairing.open')}</Text>
      </Pressable>
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  link: { fontSize: 16, color: '#1d4ed8', marginTop: 16 },
  line: { fontSize: 16 },
  good: { fontSize: 18, fontWeight: '600', color: '#1a7f37' },
  bad: { fontSize: 18, fontWeight: '600', color: '#b42318' }
})
