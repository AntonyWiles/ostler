// Stand-ins for the phone's native modules in the store-screenshot harness. Nothing here talks to
// Google or Drive: the harness shows the app signed in with a made-up address and no sync.

// expo-secure-store: the theme choice and project names, kept in the page's localStorage.
export function getItem(key: string): string | null {
  return localStorage.getItem(key)
}
export function setItem(key: string, value: string): void {
  localStorage.setItem(key, value)
}
export async function getItemAsync(key: string): Promise<string | null> {
  return getItem(key)
}
export async function setItemAsync(key: string, value: string): Promise<void> {
  setItem(key, value)
}
export async function deleteItemAsync(key: string): Promise<void> {
  localStorage.removeItem(key)
}

// react-native-quick-crypto
export const randomUUID = (): string => crypto.randomUUID()
export const install = (): void => {}
export default { randomUUID, install }

// expo-status-bar: the screenshot frame draws its own status bar.
export const StatusBar = (): null => null

// @react-native/assets-registry (react-native-svg's web image helper): no bundled assets here.
export const getAssetByID = (): null => null
