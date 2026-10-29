import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { useTheme } from '../theme'
import { formStyles } from './formStyles'
import { TopBar } from './TopBar'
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
interface Props {
  /** The database's schema version and the newest this app knows, once the database is open. */
  check: { fileVersion: number; latestVersion: number } | null
  onBack: () => void
}

export function Settings({ check, onBack }: Props) {
  const theme = useTheme()
  const s = formStyles(theme)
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
    <>
      <TopBar theme={theme} title={t('mobile:settings.title')} onBack={onBack} />
      <ScrollView contentContainerStyle={s.container}>
        <Text style={s.heading}>{t('mobile:settings.googleAccount')}</Text>

        {email === null ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void onSignIn()}
            style={s.button}
          >
            <Text style={s.buttonText}>
              {busy ? t('mobile:settings.signingIn') : t('mobile:settings.signIn')}
            </Text>
          </Pressable>
        ) : (
          <View style={s.block}>
            <Text style={s.line}>{t('mobile:settings.signedInAs', { email })}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void onSignOut()}
              style={s.secondaryButton}
            >
              <Text style={s.secondaryButtonText}>{t('mobile:settings.signOut')}</Text>
            </Pressable>
          </View>
        )}
        {notice !== null && <Text style={s.bad}>{notice}</Text>}

        {email !== null && (
          <View style={s.block}>
            {listing.state === 'loading' && (
              <View style={s.row}>
                <ActivityIndicator color={theme.accent} />
                <Text style={s.line}>{t('mobile:settings.folderLoading')}</Text>
              </View>
            )}
            {listing.state === 'missing' && (
              <Text style={s.bad}>{t('mobile:settings.folderNotFound')}</Text>
            )}
            {listing.state === 'failed' && (
              <Text style={s.bad}>{t('mobile:settings.folderFailed')}</Text>
            )}
            {listing.state === 'ready' && (
              <>
                <Text style={s.heading}>{t('mobile:settings.folderHeading')}</Text>
                {listing.folders.length === 0 ? (
                  <Text style={s.line}>{t('mobile:settings.folderEmpty')}</Text>
                ) : (
                  listing.folders.map((name, index) => (
                    <Text key={`${index}-${name}`} style={s.line}>
                      {name}
                    </Text>
                  ))
                )}
              </>
            )}
          </View>
        )}
        {check !== null && (
          <Text
            style={[s.muted, check.fileVersion !== check.latestVersion && { color: theme.danger }]}
          >
            {t('mobile:settings.schema', { file: check.fileVersion, latest: check.latestVersion })}
          </Text>
        )}
      </ScrollView>
    </>
  )
}
