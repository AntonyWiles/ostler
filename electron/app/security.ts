import { session, shell } from 'electron'

/**
 * Web content gets no permissions at all: no camera, microphone, location,
 * notifications, clipboard or anything else Chromium would otherwise prompt
 * for or grant. Notifications are shown by main (NotificationService), and
 * copying goes through the COPY_TEXT call.
 */
export function denyWebPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false)
  )
  session.defaultSession.setPermissionCheckHandler(() => false)
}

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:'])

/** Whether `url` is one Nexus may hand to the operating system: http and https only. */
export function isAllowedExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}

/** The one way Nexus opens a link in the user's browser. */
export async function openExternalUrl(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) throw new Error('Only http and https links can be opened')
  await shell.openExternal(url)
}
