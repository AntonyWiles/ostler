import { dialog, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { IPC_CHANNELS } from '@shared/ostler-api'
import type {
  CreateDayOffInput,
  DayOff,
  DaysOffFile,
  DaysOffImportInput,
  DaysOffQuery,
  SharedAwayQuery,
  UpdateDayOffInput
} from '@shared/ostler-api'
import { MAX_ICS_BYTES } from '@shared/import/ics-read'
import type { DaysOffService } from '../services/days-off-service'
import type { AwaySharingService } from '../services/away-sharing-service'
import { handleIpc } from './handle-ipc'
import { t } from '@shared/i18n'

export interface DaysOffHandlerDependencies {
  daysOffService: DaysOffService
  awaySharingService: AwaySharingService
  getMainWindow(): BrowserWindow | null
  /** Pushes ON_PROJECT_STATE_CHANGE with field 'daysOff'. */
  notifyDaysOffChanged(): void
}

/**
 * Days off (N3.2). Global, so no project is resolved; the service validates
 * every id, date and person, the same as for the automation API. Main shows
 * the file dialog and checks the file's size before reading it.
 */
export function registerDaysOffHandlers({
  daysOffService,
  awaySharingService,
  getMainWindow,
  notifyDaysOffChanged
}: DaysOffHandlerDependencies): void {
  const mutating = <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (...args: TArgs) => TResult
  ) =>
    handleIpc(channel, async (_event, ...args: TArgs) => {
      const result = handler(...args)
      notifyDaysOffChanged()
      return result
    })

  handleIpc(IPC_CHANNELS.GET_SHARED_AWAY, async (_event, query: SharedAwayQuery) =>
    awaySharingService.listOthers(query)
  )
  handleIpc(IPC_CHANNELS.GET_AWAY_SHARING, async (_event, projectId: string) =>
    awaySharingService.isShared(projectId)
  )
  handleIpc(IPC_CHANNELS.SET_AWAY_SHARING, async (_event, projectId: string, shared: boolean) => {
    awaySharingService.setShared(projectId, shared === true)
    return awaySharingService.isShared(projectId)
  })

  handleIpc(IPC_CHANNELS.GET_DAYS_OFF, async (_event, query?: DaysOffQuery) =>
    daysOffService.list(query ?? {})
  )
  mutating(IPC_CHANNELS.CREATE_DAY_OFF, (input: CreateDayOffInput) => daysOffService.create(input))
  mutating(IPC_CHANNELS.UPDATE_DAY_OFF, (dayOffId: string, updates: UpdateDayOffInput) =>
    daysOffService.update(dayOffId, updates)
  )
  mutating(IPC_CHANNELS.REMOVE_DAY_OFF, (dayOffId: string) => daysOffService.remove(dayOffId))
  mutating(IPC_CHANNELS.RESTORE_DAYS_OFF, (days: DayOff[]) => daysOffService.restore(days))
  mutating(IPC_CHANNELS.IMPORT_DAYS_OFF, (input: DaysOffImportInput) =>
    daysOffService.importFile(input)
  )
  mutating(IPC_CHANNELS.REMOVE_DAYS_OFF_FILE, (fileName: string, personId?: string | null) =>
    daysOffService.removeFile(fileName, personId)
  )
  handleIpc(IPC_CHANNELS.PREVIEW_DAYS_OFF_IMPORT, async (_event, input: DaysOffImportInput) =>
    daysOffService.importFile(input, { dryRun: true })
  )

  handleIpc(IPC_CHANNELS.CHOOSE_DAYS_OFF_FILE, async (): Promise<DaysOffFile | null> => {
    const window = getMainWindow()
    const options = {
      title: t('errors:daysOffHandlers.chooseFile'),
      properties: ['openFile' as const],
      filters: [{ name: t('errors:daysOffHandlers.calendarFile'), extensions: ['ics'] }]
    }
    const choice = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const chosen = choice.filePaths[0]
    if (choice.canceled || !chosen) return null
    if (fs.statSync(chosen).size > MAX_ICS_BYTES) throw new Error(t('errors:icsRead.tooBig'))
    return { fileName: path.basename(chosen), text: fs.readFileSync(chosen, 'utf8') }
  })
}
