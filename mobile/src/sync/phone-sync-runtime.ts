import { Platform } from 'react-native'
import { DriveChangesPoller } from '../../../electron/services/sync/drive-changes'
import { DriveTransport, pollerSubscription } from '../../../electron/services/sync/drive-transport'
import { BRAND } from '../../../src/shared/brand'
import type { OstlerDatabase } from '../db/database'
import { createPhoneDriveClient } from '../google/drive'
import { PhoneSync, type SyncDatabase } from './phone-sync'

/** A name the other members will recognise: the phone's model, else the app's name. */
function deviceName(): string {
  const model = (Platform.constants as { Model?: string }).Model
  return model ? `${model} (${BRAND.name})` : `${BRAND.name} phone`
}

/**
 * The phone's sync loop on its real parts: the one Drive client of the signed-in account, the
 * account's one change poller, and the open database. Created after sign-in; the app starts and
 * stops it with the foreground.
 */
export function createPhoneSync(
  db: OstlerDatabase,
  onChanged: (projectId: string) => void
): PhoneSync {
  const client = createPhoneDriveClient()
  const poller = new DriveChangesPoller(client)
  return new PhoneSync({
    // The adapter has the calls the engine's core files make (report 07).
    db: db as unknown as SyncDatabase,
    openTransport: (place) =>
      new DriveTransport(client, place, { subscribe: pollerSubscription(poller) }),
    poller,
    now: Date.now,
    deviceName: deviceName(),
    // Only the message of an error is logged, never a request or a key.
    log: (message, error) =>
      console.log(`OSTLER09 ${message}`, error instanceof Error ? error.message : ''),
    onChanged
  })
}
