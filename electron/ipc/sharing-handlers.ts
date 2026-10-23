import { dialog, type BrowserWindow } from 'electron'
import { copyText } from '../app/clipboard'
import * as path from 'path'
import { IPC_CHANNELS, type JoinShareResult } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { isRefusal } from '@shared/refusal'
import type { ConfigStore } from '../config-store'
import { RemoveMemberError } from '../services/sync/rotation'
import { PersonLinkError } from '../services/sync/person-links'
import { parseInvite, SharingError } from '../services/sync/sharing'
import type { SyncService } from '../services/sync/sync-service'
import type { SyncServerSettings } from '../services/sync/sync-server-settings'
import { SyncServerError } from '../services/sync/http-transport'
import { randomUUID } from 'node:crypto'
import { handleIpc } from './handle-ipc'

export interface SharingHandlerDependencies {
  syncService: SyncService
  /** The sync server (integrations phase 7); null when it can't be kept. */
  syncServer: SyncServerSettings | null
  configStore: ConfigStore
  dataDir: string
  getMainWindow(): BrowserWindow | null
}

/**
 * Sharing a project through a synced folder (docs/plans/integrations/shared-folder-sync.md, S9b).
 * Folders are chosen in main's own picker, never sent by the renderer. The
 * invite goes from main straight to the clipboard; it is never returned to the
 * renderer or logged. A pasted invite comes in only to join.
 */
export function registerSharingHandlers({
  syncService,
  syncServer,
  configStore,
  dataDir,
  getMainWindow
}: SharingHandlerDependencies): void {
  const chooseFolder = async (title: string): Promise<string | null> => {
    const options: Electron.OpenDialogOptions = {
      title,
      properties: ['openDirectory', 'createDirectory']
    }
    const window = getMainWindow()
    const choice = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const chosen = choice.filePaths[0]
    if (choice.canceled || !chosen) return null
    const folder = path.resolve(chosen)
    // The data folder is this PC's own; sharing through it would mix the two.
    const relative = path.relative(path.resolve(dataDir).toLowerCase(), folder.toLowerCase())
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      throw new Error(t('errors:sharing.insideDataFolder'))
    }
    return folder
  }

  const refuse = (error: unknown): never => {
    if (error instanceof SharingError) throw new Error(t(`errors:sharing.${error.reason}`))
    if (error instanceof SyncServerError) {
      throw new Error(t(`errors:syncServer.call.${error.reason}`))
    }
    if (error instanceof RemoveMemberError) {
      throw new Error(t(`errors:sharing.removeMember.${error.reason}`))
    }
    if (error instanceof PersonLinkError) {
      throw new Error(t(`errors:sharing.personLink.${error.reason}`))
    }
    if (isRefusal(error) && error.message === 'not-an-owner') {
      throw new Error(t('errors:sharing.notAnOwner'))
    }
    throw error
  }

  const requireProject = (projectId: string) => {
    const project = configStore.getProjects().find((candidate) => candidate.id === projectId)
    if (!project) throw new Error(t('errors:sharing.projectNotFound'))
    return project
  }

  handleIpc(IPC_CHANNELS.GET_SHARE_STATE, (_event, projectId: string) =>
    syncService.stateOf(projectId)
  )

  handleIpc(IPC_CHANNELS.SHARE_PROJECT, async (_event, projectId: string) => {
    requireProject(projectId)
    const folder = await chooseFolder(t('errors:sharing.chooseShareFolder'))
    if (!folder) return null
    await syncService.share(projectId, folder).catch(refuse)
    const invite = syncService.invite(projectId)
    if (invite) copyText(invite)
    return syncService.stateOf(projectId)
  })

  // Through the sync server (phase 7): a new space for the project, no folder.
  handleIpc(IPC_CHANNELS.SHARE_PROJECT_ON_SERVER, async (_event, projectId: string) => {
    requireProject(projectId)
    if (!syncServer) throw new Error(t('errors:syncServer.notReady'))
    const location = syncServer.newSpace(randomUUID())
    await syncService.share(projectId, location).catch(refuse)
    const invite = syncService.invite(projectId)
    if (invite) copyText(invite)
    return syncService.stateOf(projectId)
  })

  handleIpc(IPC_CHANNELS.COPY_SHARE_INVITE, (_event, projectId: string, role?: unknown) => {
    let invite: string | null
    try {
      invite = syncService.invite(projectId, role === 'viewer' ? 'viewer' : 'editor')
    } catch (error) {
      return refuse(error)
    }
    if (!invite) throw new Error(t('errors:sharing.notShared'))
    copyText(invite)
  })

  handleIpc(
    IPC_CHANNELS.JOIN_SHARE,
    async (_event, invite: string): Promise<JoinShareResult | null> => {
      if (typeof invite !== 'string' || invite.length > 4096) {
        throw new Error(t('errors:sharing.not-an-invite'))
      }
      // An invite to a project on the sync server says where it is: no folder to choose.
      let location: string | undefined
      try {
        location = parseInvite(invite).location
      } catch (error) {
        refuse(error)
      }
      if (location && !syncServer?.canOpen(location)) {
        throw new Error(t('errors:sharing.no-sync-server'))
      }
      const folder = location ?? (await chooseFolder(t('errors:sharing.chooseJoinFolder')))
      if (!folder) return null
      const joined = await syncService.join(invite, folder).catch(refuse)
      const existing = configStore.getProjects().find((project) => project.id === joined.projectId)
      if (existing) return { projectId: existing.id, name: existing.name }
      // A joined project has no folder here (D4); one can be linked later in its settings.
      const project = configStore.registerProject({
        id: joined.projectId,
        name: joined.project?.name ?? t('errors:sharing.sharedProjectName'),
        folder: null,
        color: joined.project?.color,
        notes: joined.project?.notes,
        tags: joined.project?.tags,
        taskPrefix: joined.project?.taskPrefix
      })
      return { projectId: project.id, name: project.name }
    }
  )

  handleIpc(IPC_CHANNELS.LEAVE_SHARE, async (_event, projectId: string) => {
    await syncService.leave(projectId)
  })

  handleIpc(IPC_CHANNELS.SYNC_SHARE_NOW, async (_event, projectId: string) => {
    await syncService.syncNow(projectId)
    return syncService.stateOf(projectId)
  })

  handleIpc(
    IPC_CHANNELS.REMOVE_SHARE_MEMBER,
    async (_event, projectId: string, memberId: string) => {
      if (typeof memberId !== 'string')
        throw new Error(t('errors:sharing.removeMember.not-a-member'))
      await syncService.removeMember(projectId, memberId).catch(refuse)
      return syncService.stateOf(projectId)
    }
  )

  handleIpc(
    IPC_CHANNELS.REMOVE_SHARE_PERSON,
    async (_event, projectId: string, personKey: string) => {
      if (typeof personKey !== 'string')
        throw new Error(t('errors:sharing.removeMember.not-a-member'))
      await syncService.removePerson(projectId, personKey).catch(refuse)
      return syncService.stateOf(projectId)
    }
  )

  handleIpc(
    IPC_CHANNELS.SET_SHARE_ROLE,
    async (_event, projectId: string, personKey: string, role: unknown) => {
      if (typeof personKey !== 'string')
        throw new Error(t('errors:sharing.removeMember.not-a-member'))
      if (role !== 'owner' && role !== 'editor' && role !== 'viewer') {
        throw new Error(t('errors:sharing.invalidRole'))
      }
      await syncService.setRole(projectId, personKey, role).catch(refuse)
      return syncService.stateOf(projectId)
    }
  )

  handleIpc(IPC_CHANNELS.GET_PERSON_LINKS, (_event, projectId: string) =>
    syncService.personLinks(projectId)
  )

  handleIpc(
    IPC_CHANNELS.ANSWER_PERSON_LINK,
    (_event, projectId: string, personKey: string, candidatePersonId: string, answer: string) => {
      if (typeof personKey !== 'string' || typeof candidatePersonId !== 'string') {
        throw new Error(t('errors:sharing.personLink.not-a-candidate'))
      }
      if (answer !== 'yes' && answer !== 'no') {
        throw new Error(t('errors:sharing.personLink.not-a-candidate'))
      }
      try {
        return syncService.answerPersonLink(projectId, personKey, candidatePersonId, answer)
      } catch (error) {
        return refuse(error)
      }
    }
  )
}
