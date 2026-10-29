import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { currentAccount, signIn, signOut, type SignInResult } from '../google/account'
import { SignInRequiredError } from '../google/drive-request'
import { listOstlerFolder } from '../google/drive'

type Listing =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'failed' }
  | { state: 'ready'; folders: string[] }

/** Sign in or out of Google; once signed in, proves Drive access by listing Ostler's folders. */
export function Settings({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [listing, setListing] = useState<Listing>({ state: 'idle' })

  const load = useCallback(async () => {
    setListing({ state: 'loading' })
    try {
      const { folders } = await listOstlerFolder()
      setListing(folders === null ? { state: 'missing' } : { state: 'ready', folders })
    } catch (error) {
      if (error instanceof SignInRequiredError) {
        // Google refused the token (testing mode asks again every 7 days): sign in again.
        setEmail(null)
        setListing({ state: 'idle' })
        setNotice(t('mobile:settings.signInAgain'))
      } else {
        setListing({ state: 'failed' })
      }
    }
  }, [])

  useEffect(() => {
    let alive = true
    void currentAccount().then((account) => {
      if (!alive || !account) return
      setEmail(account)
      void load()
    })
    return () => {
      alive = false
    }
  }, [load])

  const noticeFor = (result: SignInResult): string | null => {
    if (result.status === 'no-play-services') return t('mobile:settings.playServicesMissing')
    if (result.status === 'failed') return t('mobile:settings.signInFailed')
    return null
  }

  const onSignIn = async () => {
    setBusy(true)
    setNotice(null)
    const result = await signIn()
    setBusy(false)
    setNotice(noticeFor(result))
    if (result.status === 'signed-in') {
      setEmail(result.email)
      void load()
    }
  }

  const onSignOut = async () => {
    setBusy(true)
    await signOut()
    setBusy(false)
    setEmail(null)
    setNotice(null)
    setListing({ state: 'idle' })
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.link}>
        <Text style={styles.linkText}>{t('mobile:settings.back')}</Text>
      </Pressable>
      <Text style={styles.title}>{t('mobile:settings.title')}</Text>
      <Text style={styles.heading}>{t('mobile:settings.googleAccount')}</Text>

      {email === null ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void onSignIn()}
          style={styles.button}
        >
          <Text style={styles.buttonText}>
            {busy ? t('mobile:settings.signingIn') : t('mobile:settings.signIn')}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.block}>
          <Text style={styles.line}>{t('mobile:settings.signedInAs', { email })}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void onSignOut()}
            style={styles.button}
          >
            <Text style={styles.buttonText}>{t('mobile:settings.signOut')}</Text>
          </Pressable>
        </View>
      )}
      {notice !== null && <Text style={styles.bad}>{notice}</Text>}

      {email !== null && (
        <View style={styles.block}>
          {listing.state === 'loading' && (
            <View style={styles.row}>
              <ActivityIndicator />
              <Text style={styles.line}>{t('mobile:settings.folderLoading')}</Text>
            </View>
          )}
          {listing.state === 'missing' && (
            <Text style={styles.bad}>{t('mobile:settings.folderNotFound')}</Text>
          )}
          {listing.state === 'failed' && (
            <Text style={styles.bad}>{t('mobile:settings.folderFailed')}</Text>
          )}
          {listing.state === 'ready' && (
            <>
              <Text style={styles.heading}>{t('mobile:settings.folderHeading')}</Text>
              {listing.folders.length === 0 ? (
                <Text style={styles.line}>{t('mobile:settings.folderEmpty')}</Text>
              ) : (
                listing.folders.map((name, index) => (
                  <Text key={`${index}-${name}`} style={styles.line}>
                    {name}
                  </Text>
                ))
              )}
            </>
          )}
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 56, gap: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '600', marginTop: 8 },
  block: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { fontSize: 16 },
  link: { alignSelf: 'flex-start', paddingVertical: 4 },
  linkText: { fontSize: 16, color: '#1d4ed8' },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  bad: { fontSize: 16, color: '#b42318' }
})
