import { dialog, type BrowserWindow } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { IPC_CHANNELS, type PersonalSpaceState } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { RemoveMemberError } from '../services/sync/rotation'
import { findPersonalSpace, PersonalSpaceError } from '../services/sync/personal-space'
import { syncedRoots } from '../services/sync/share-folder-finder'
import type { SyncService } from '../services/sync/sync-service'
import { handleIpc } from './handle-ipc'

export interface DevicesHandlerDependencies {
  syncService: SyncService
  dataDir: string
  getMainWindow(): BrowserWindow | null
}

/** The longest device name a person can give (the same limit the sync files check). */
const DEVICE_NAME_MAX = 100

/**
 * The personal space (people and devices, D13, D16, D20): making it, joining it
 * from another device with a code, allowing a device in, and removing one. Folders are found or
 * chosen in main, never by the renderer; keys and codes never leave main except as the state
 * below shows them.
 */
export function registerDevicesHandlers({
  syncService,
  dataDir,
  getMainWindow
}: DevicesHandlerDependencies): void {
  // Set when this PC asked to join; cleared once it has joined.
  let requested = false

  // The data folder is this PC's own; a personal space there would mix the two.
  const assertOutsideDataFolder = (folder: string): string => {
    const relative = path.relative(path.resolve(dataDir).toLowerCase(), folder.toLowerCase())
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      throw new Error(t('errors:sharing.insideDataFolder'))
    }
    return folder
  }

  const deviceName = (given: unknown): string => {
    const name = typeof given === 'string' ? given.trim().slice(0, DEVICE_NAME_MAX) : ''
    return name || os.hostname() || t('desktop:services.thisDevice')
  }

  /** The Google Drive "My Drive" on this PC, the first place a personal space goes; else the person picks. */
  const chooseRoot = async (): Promise<string | null> => {
    const drive = syncedRoots(process.env, fs).find(
      (root) => path.basename(root).toLowerCase() === 'my drive'
    )
    if (drive) return assertOutsideDataFolder(drive)
    const options: Electron.OpenDialogOptions = {
      title: t('errors:personalSpace.chooseFolder'),
      properties: ['openDirectory', 'createDirectory']
    }
    const window = getMainWindow()
    const choice = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const chosen = choice.filePaths[0]
    if (choice.canceled || !chosen) return null
    return assertOutsideDataFolder(path.resolve(chosen))
  }

  /** The personal space's folder: this PC's own, or one a synced root holds (after the other PC made it). */
  const spaceFolder = (): string | null =>
    syncService.personalSpaceFolder() ?? findPersonalSpace(syncedRoots(process.env, fs), fs)

  const refuse = (error: unknown): never => {
    if (error instanceof PersonalSpaceError) {
      throw new Error(t(`errors:personalSpace.${error.reason}`))
    }
    if (error instanceof RemoveMemberError) {
      throw new Error(t(`errors:sharing.removeMember.${error.reason}`))
    }
    throw error
  }

  /** The state the settings show. Looks for the space and tries to finish pairing when it is waiting. */
  const stateOf = async (): Promise<PersonalSpaceState> => {
    const own = syncService.personalSpaceFolder()
    if (own) {
      const devices = syncService.personalDevices().map((device) => ({
        deviceId: device.deviceId,
        name: device.name,
        isThisDevice: device.isThisDevice,
        revoked: device.revoked
      }))
      return {
        on: true,
        folder: own,
        waitingForApproval: false,
        thisDeviceName: deviceName(undefined),
        joinCode: null,
        pulled: syncService.personalPulled(),
        devices,
        requests: await syncService.pendingPairingRequests(own).catch(() => [])
      }
    }
    const folder = spaceFolder()
    if (folder) {
      // A device is waiting for the keys another device writes; it joins once they are there.
      const result = await syncService.completePairing(folder).catch(() => 'waiting' as const)
      if (result === 'paired') {
        requested = false
        return stateOf()
      }
    }
    return {
      on: false,
      folder,
      waitingForApproval: requested && folder !== null,
      thisDeviceName: deviceName(undefined),
      joinCode:
        requested && folder !== null
          ? await syncService.joinCodeFor(folder).catch(() => null)
          : null,
      pulled: false,
      devices: [],
      requests: []
    }
  }

  const requireSpace = (): string => {
    const folder = syncService.personalSpaceFolder()
    if (!folder) throw new Error(t('errors:personalSpace.no-personal-space'))
    return folder
  }

  const requireDeviceId = (value: unknown): string => {
    if (typeof value !== 'string' || !/^[0-9a-f]{32}$/.test(value)) {
      throw new Error(t('errors:personalSpace.no-such-device'))
    }
    return value
  }

  handleIpc(IPC_CHANNELS.GET_PERSONAL_SPACE, () => stateOf())

  handleIpc(
    IPC_CHANNELS.CREATE_PERSONAL_SPACE,
    async (_event, name?: unknown): Promise<PersonalSpaceState | null> => {
      const root = await chooseRoot()
      if (!root) return null
      await syncService.createPersonalSpace(root, deviceName(name)).catch(refuse)
      return stateOf()
    }
  )

  handleIpc(
    IPC_CHANNELS.REQUEST_PAIRING,
    async (_event, name?: unknown): Promise<PersonalSpaceState> => {
      const folder = spaceFolder()
      if (!folder) throw new Error(t('errors:personalSpace.noFolderFound'))
      await syncService.requestPairing(folder, deviceName(name)).catch(refuse)
      requested = true
      return stateOf()
    }
  )

  handleIpc(
    IPC_CHANNELS.ALLOW_DEVICE,
    async (_event, deviceId: unknown): Promise<PersonalSpaceState> => {
      await syncService.allowDevice(requireSpace(), requireDeviceId(deviceId)).catch(refuse)
      return stateOf()
    }
  )

  handleIpc(
    IPC_CHANNELS.REMOVE_DEVICE,
    async (_event, deviceId: unknown): Promise<PersonalSpaceState> => {
      await syncService
        .removePersonalDevice(requireSpace(), requireDeviceId(deviceId))
        .catch(refuse)
      return stateOf()
    }
  )
}
