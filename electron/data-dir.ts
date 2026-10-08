import { join } from 'path'
import { BRAND } from '@shared/brand'

/**
 * Where Nexus keeps its runtime data: `NEXUS_USER_DATA` when set, otherwise
 * `<appData>/<BRAND.dataFolderName>`. Pinned explicitly so the folder never
 * follows Electron's name-derived default, which would move every user's data
 * if the package or product name changed.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv, appDataPath: string): string {
  const override = env.NEXUS_USER_DATA
  if (override) return override
  return join(appDataPath, BRAND.dataFolderName)
}
