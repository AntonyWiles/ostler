import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@shared/i18n/index'
import { pairingErrorKey, type PairingState, type PhonePairing } from '../sync/phone-pairing'

interface Props {
  /** Null until the person has signed in (pairing is made after sign-in). */
  pairing: PhonePairing | null
  onBack: () => void
}

/** "Set up from my other device": shows the code and waits for a PC to allow this phone. */
export function Pairing({ pairing, onBack }: Props) {
  const [state, setState] = useState<PairingState | null>(pairing ? pairing.state() : null)

  useEffect(() => {
    if (!pairing) {
      setState(null)
      return
    }
    setState(pairing.state())
    const stop = pairing.subscribe(setState)
    return stop
  }, [pairing])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.link}>
        <Text style={styles.linkText}>{t('mobile:settings.back')}</Text>
      </Pressable>
      <Text style={styles.title}>{t('mobile:pairing.title')}</Text>

      {pairing === null || state === null ? (
        <Text style={styles.bad}>{t('mobile:pairing.signInFirst')}</Text>
      ) : state.phase === 'paired' ? (
        <Text style={styles.good}>{t('mobile:pairing.paired')}</Text>
      ) : (
        <View style={styles.block}>
          <Text style={styles.line}>{t('mobile:pairing.intro')}</Text>
          <Text style={styles.line}>{t('mobile:pairing.step1')}</Text>
          <Text style={styles.line}>{t('mobile:pairing.step2')}</Text>
          <Text style={styles.line}>{t('mobile:pairing.step3')}</Text>

          {state.phase === 'idle' && (
            <Pressable
              accessibilityRole="button"
              onPress={() => void pairing.start()}
              style={styles.button}
            >
              <Text style={styles.buttonText}>{t('mobile:pairing.start')}</Text>
            </Pressable>
          )}

          {state.phase === 'looking' && (
            <View style={styles.block}>
              <ActivityIndicator />
              <Text style={styles.line}>{t('mobile:pairing.looking')}</Text>
            </View>
          )}

          {state.phase === 'waiting' && (
            <View style={styles.block}>
              {state.code === null ? (
                <Text style={styles.line}>{t('mobile:pairing.noCodeYet')}</Text>
              ) : (
                <>
                  <Text style={styles.line}>{t('mobile:pairing.codeLabel')}</Text>
                  <Text accessibilityLabel={state.code.split('').join(' ')} style={styles.code}>
                    {state.code}
                  </Text>
                </>
              )}
              <ActivityIndicator />
              <Text style={styles.line}>{t('mobile:pairing.waiting')}</Text>
              <Pressable accessibilityRole="button" onPress={() => pairing.cancel()} style={styles.link}>
                <Text style={styles.linkText}>{t('mobile:pairing.cancel')}</Text>
              </Pressable>
            </View>
          )}

          {state.phase === 'failed' && (
            <View style={styles.block}>
              <Text style={styles.bad}>
                {t(pairingErrorKey(state.failure ?? 'failed'))}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void pairing.start()}
                style={styles.button}
              >
                <Text style={styles.buttonText}>{t('mobile:pairing.tryAgain')}</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 56, gap: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  block: { gap: 8 },
  line: { fontSize: 16 },
  code: { fontSize: 40, fontWeight: '700', letterSpacing: 6 },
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
  good: { fontSize: 16, color: '#15803d' },
  bad: { fontSize: 16, color: '#b42318' }
})
