import type { ExpoConfig } from 'expo/config'
import { BRAND } from '../src/shared/brand'

// Identity comes from the shared brand file, never typed here. The Android package name is
// permanent once the app is on Play, so it is `BRAND.appUserModelId` and nothing else.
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
  plugins: ['react-native-quick-crypto', 'expo-secure-store']
}

export default config
