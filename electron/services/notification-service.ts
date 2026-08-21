import { Notification, BrowserWindow } from 'electron'
import type { NexusNotification, NotificationType, NexusConfig } from '@shared/nexus-api'
import { v4 as uuidv4 } from 'uuid'
import { IPC_CHANNELS } from '@shared/nexus-api'

export class NotificationService {
  private lastNotificationTime: Map<NotificationType, number> = new Map()

  constructor(
    private getConfig: () => NexusConfig,
    private mainWindow: BrowserWindow
  ) {}

  public notify(
    type: NotificationType,
    title: string,
    body: string,
    projectId: string | null
  ): void {
    if (!this.shouldNotify(type)) return
    if (this.isRateLimited(type)) return

    // Update rate limit map
    this.lastNotificationTime.set(type, Date.now())

    // Create system notification
    if (Notification.isSupported()) {
      const notification = new Notification({
        title,
        body
      })
      notification.on('click', () => {
        if (this.mainWindow) {
          if (this.mainWindow.isMinimized()) this.mainWindow.restore()
          this.mainWindow.focus()
        }
      })
      notification.show()
    }

    // Emit event to renderer via IPC
    const payload: NexusNotification = {
      id: uuidv4(),
      type,
      title,
      body,
      projectId,
      timestamp: Date.now()
    }

    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IPC_CHANNELS.ON_NOTIFICATION, payload)
    }
  }

  private shouldNotify(type: NotificationType): boolean {
    const config = this.getConfig()
    if (!config.notifications.enabled) return false

    switch (type) {
      case 'build_failure':
        return config.notifications.onBuildFailure
      case 'large_changeset':
        return config.notifications.onLargeChangeset
      case 'agent_session_start':
      case 'agent_session_end':
        return config.notifications.onAgentSessionChange
      case 'info':
        return true
      default:
        return false
    }
  }

  private isRateLimited(type: NotificationType): boolean {
    const lastTime = this.lastNotificationTime.get(type)
    if (!lastTime) return false

    // 30 seconds rate limit
    return Date.now() - lastTime < 30000
  }
}
