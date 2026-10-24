import type { SyncProvider } from '@shared/ostler-api'

/** The sync apps' own names, as they write them in every language. */
export const SYNC_PROVIDER_NAMES: Record<SyncProvider, string> = {
  onedrive: 'OneDrive',
  'google-drive': 'Google Drive',
  dropbox: 'Dropbox'
}

/**
 * Where a synced folder is, for a person to find it: "Google Drive › My Drive › Ostler"
 * rather than a drive-letter path. A folder in no known sync service is shown as it is.
 */
export function placeOf(folder: string): string {
  const parts = folder.split(/[\\/]+/).filter(Boolean)
  const myDrive = parts.findIndex((part) => part.toLowerCase() === 'my drive')
  if (myDrive >= 0) return ['Google Drive', ...parts.slice(myDrive)].join(' › ')
  const service = parts.findIndex((part) => /^(onedrive|dropbox)/i.test(part))
  return service >= 0 ? parts.slice(service).join(' › ') : folder
}
