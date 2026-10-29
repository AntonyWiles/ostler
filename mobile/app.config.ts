import type { ExpoConfig } from 'expo/config'
import path from 'path'
import { loadModuleSync } from '@expo/require-utils'
import type { BRAND as BrandType } from '../src/shared/brand'

// Expo compiles only this file; a plain `import` of the .ts brand file fails in Node's require.
const { BRAND } = loadModuleSync(path.join(__dirname, '../src/shared/brand.ts')) as {
  BRAND: typeof BrandType
}

// Identity comes from the shared brand file, never typed here. The Android package name is
// permanent once the app is on Play, so it is `BRAND.appUserModelId` and nothing else.
// The plugin wants an iOS URL scheme even though the app is Android-only. The value below is a
// placeholder; set it from the iOS client id if an iOS build is ever added.
const IOS_URL_SCHEME =
  process.env.OSTLER_GOOGLE_IOS_URL_SCHEME ?? 'com.googleusercontent.apps.ostler-android-only'

const config: ExpoConfig = {
  name: BRAND.name,
  slug: BRAND.appUserModelId.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  scheme: BRAND.urlScheme,
  platforms: ['android'],
  android: {
    package: BRAND.appUserModelId,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png'
    },
    predictiveBackGestureEnabled: false
  },
  plugins: [
    'react-native-quick-crypto',
    'expo-secure-store',
    ['@react-native-google-signin/google-signin', { iosUrlScheme: IOS_URL_SCHEME }]
  ]
}

export default config
