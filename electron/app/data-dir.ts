import { join } from 'path'
import { BRAND } from '@shared/brand'

/** The argument a development run's shell entries carry its data folder in (P8.2). */
export const USER_DATA_ARGUMENT = '--nexus-user-data='

/**
 * Where Nexus keeps its runtime data: `NEXUS_USER_DATA` when set, otherwise
 * `<appData>/<BRAND.dataFolderName>`. Pinned explicitly so the folder never
 * follows Electron's name-derived default, which would move every user's data
 * if the package or product name changed.
 *
 * A development build also reads `--nexus-user-data=<folder>` from its
 * arguments: that is how a deep link or jump-list entry a scratch run
 * registered (NEXUS_SHELL_INTEGRATION=1) starts Nexus against the same
 * scratch folder rather than the default one. A packaged build ignores it.
 */
export function resolveDataDir(
  env: NodeJS.ProcessEnv,
  appDataPath: string,
  argv: readonly string[] = [],
  packaged = true
): string {
  const override = env.NEXUS_USER_DATA
  if (override) return override
  if (!packaged) {
    const argument = argv.find((arg) => arg.startsWith(USER_DATA_ARGUMENT))
    const folder = argument?.slice(USER_DATA_ARGUMENT.length)
    if (folder) return folder
  }
  return join(appDataPath, BRAND.dataFolderName)
}
