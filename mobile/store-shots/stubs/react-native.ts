// react-native for the harness: react-native-web, plus the native-only names that
// react-native-svg's shared files import (never called on the web path).
export * from 'react-native-web'
export const TurboModuleRegistry = { get: () => null, getEnforcing: () => null }
export const codegenNativeComponent = () => 'View'
