import { Notification, BrowserWindow } from 'electron'
import type {
  NavigateRequest,
  NexusNotification,
  NotificationType,
  NexusConfig
} from '@shared/nexus-api'
import { v4 as uuidv4 } from 'uuid'
import { IPC_CHANNELS } from '@shared/nexus-api'
import { inQuietHours } from '@shared/reminder-settings'

/** Reminders and Inbox items are each worth seeing; the rest are rate-limited. */
const UNLIMITED: readonly NotificationType[] = [
  'reminder',
  'agent_question',
  'review_waiting',
  'blocker'
]

export class NotificationService {
  private lastNotificationTime: Map<NotificationType, number> = new Map()

  constructor(
    private getConfig: () => NexusConfig,
    private mainWindow: BrowserWindow,
    private now: () => Date = () => new Date()
  ) {}

  /**
   * Shows a Windows notification, if the settings allow it: notifications
   * on, this kind on, not in quiet hours, and never for a disabled project.
   * `target` is where a click takes the person (P5.6): main focuses the
   * window and sends a navigate event the renderer obeys.
   */
  public notify(
    type: NotificationType,
    title: string,
    body: string,
    projectId: string | null,
    target?: NavigateRequest
  ): void {
    if (!this.shouldNotify(type, projectId)) return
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
        if (!this.mainWindow || this.mainWindow.isDestroyed()) return
        if (this.mainWindow.isMinimized()) this.mainWindow.restore()
        this.mainWindow.focus()
        if (target) this.mainWindow.webContents.send(IPC_CHANNELS.ON_NAVIGATE, target)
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

  /** The one gate every desktop notification passes. */
  shouldNotify(type: NotificationType, projectId: string | null): boolean {
    const config = this.getConfig()
    const settings = config.notifications
    if (!settings.enabled) return false
    if (
      projectId &&
      !config.projects.some((project) => project.id === projectId && project.enabled)
    )
      return false
    if (inQuietHours(this.now(), settings)) return false

    switch (type) {
      case 'build_failure':
        return settings.onBuildFailure
      case 'large_changeset':
        return settings.onLargeChangeset
      case 'agent_session_start':
      case 'agent_session_end':
        return settings.onAgentSessionChange
      case 'reminder':
        return settings.onReminder
      case 'agent_question':
        return settings.onAgentQuestion
      case 'review_waiting':
        return settings.onReviewWaiting
      case 'blocker':
        return settings.onBlocker
      case 'info':
        return true
      default:
        return false
    }
  }

  private isRateLimited(type: NotificationType): boolean {
    if (UNLIMITED.includes(type)) return false
    const lastTime = this.lastNotificationTime.get(type)
    if (!lastTime) return false

    // 30 seconds rate limit
    return Date.now() - lastTime < 30000
  }
}
