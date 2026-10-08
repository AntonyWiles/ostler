/**
 * The single source of the product's identity: its display names, Windows
 * identity, data folder and links. The public name may change before release
 * (roadmap D3), so the app's chrome reads these values instead of typing the
 * name out. `scripts/check-brand.cjs` (run by `npm run lint`) keeps
 * package.json (`build.productName`, `build.appId`, the deep-link scheme, the
 * publisher in `author` and the GitHub release feed in `build.publish`) and
 * the uninstaller's data folder (`build/installer.nsh`) in step with this file.
 *
 * Internal identifiers never change with the brand: `nexus:*` IPC channels,
 * `nexus_*` agent tools, `NEXUS_USER_DATA`, `nexus/session/*` branches and the
 * `nexus-library:` scheme.
 */
export const BRAND = {
  name: 'Nexus', // shown in the UI
  fullName: 'Nexus Dashboard', // window title, installer, About
  publisher: 'Nexus Dashboard', // the installer's publisher, in Windows' installed apps list
  aiName: 'Nexus AI',
  sampleProjectName: 'Welcome to Nexus', // the built-in sample project (P5.8)
  appUserModelId: 'com.nexus.dashboard', // Windows notifications identity: never change casually
  dataFolderName: 'nexus-dashboard', // under %APPDATA%: never change, or every user's data moves
  // Deep links (P8.2): nexus-dashboard://inbox. Registered with Windows, so
  // changing it breaks every link and jump-list entry already handed out.
  urlScheme: 'nexus-dashboard',
  repositoryUrl: 'https://github.com/AntonyWiles/ostler',
  issuesUrl: 'https://github.com/AntonyWiles/ostler/issues'
} as const
