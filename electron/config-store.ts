import * as fs from 'fs'
import { BRAND } from '@shared/brand'
import { LEGACY_NAMES } from '@shared/legacy-names'
import { normalizeAgentLimits, normalizeModelPrices } from '@shared/agent-run-history'
import { parseTryCommand } from '@shared/try-it'
import { normalizePopOutSettings } from '@shared/pop-out'
import { normalizeStickyTaskSettings } from '@shared/sticky-task'
import {
  addLesson,
  editLesson,
  parseProjectLessons,
  projectLessons,
  removeLesson
} from '@shared/project-lessons'
import * as path from 'path'
import { randomBytes } from 'crypto'
import { v4 as uuidv4 } from 'uuid'
import {
  OstlerConfig,
  OstlerConfigUpdate,
  WatchedProject,
  ProjectAutoDispatchConfig,
  DEFAULT_CONFIG,
  DEFAULT_BACKUP_SETTINGS,
  AI_VISION_SETTINGS,
  isAIEffortLevel,
  normalizeBackupSettings,
  normalizeDesktopSettings,
  isValidHotkey,
  DEFAULT_DESKTOP_SETTINGS,
  DEFAULT_UPDATE_SETTINGS,
  normalizeUpdateSettings,
  MAX_PROJECT_CONVENTIONS_LENGTH,
  type ProjectLesson,
  THEME_SETTINGS,
  DENSITY_SETTINGS,
  ACCENT_SETTINGS,
  START_PAGE_SETTINGS,
  ESTIMATE_UNITS,
  type EstimateUnit,
  type DemoKind,
  type StartPageSetting,
  type ThemeSetting,
  type DensitySetting,
  type AccentSetting
} from '@shared/ostler-api'
import {
  encryptApiKey,
  isEncryptedSecret,
  isEncryptionAvailable,
  openSecret,
  sealSecret
} from './safe-storage'
import { backupTimestamp } from './services/database/backup-timestamp'
import { projectFolder } from '@shared/project-folder'
import { parseAgentSetup } from '@shared/workspace-setup'
import { normalizeGithubRepositorySetting } from '@shared/github/github-reference'
import { AI_PROFILE_SETTINGS, type AiProfileSetting } from '@shared/ai-profile'
import { PROJECT_COLORS } from '@shared/project-colors'
import { normalizeAreaName, normalizeAreas, type ProjectArea } from '@shared/project-areas'
import { normalizeProjectIcon } from '@shared/project-icons'
import { SHARED_PROJECT_FIELDS } from '@shared/sync/shared-project-fields'
import {
  DEFAULT_PROJECT_STAGE,
  normalizeProjectStage,
  normalizeProjectStageNames,
  parseProjectStage,
  type ProjectStage
} from '@shared/project-stages'
import {
  DEFAULT_UPDATE_REMINDER,
  normalizeUpdateReminder,
  parseUpdateReminder
} from '@shared/status-updates'
import { toIsoDate } from '@shared/dates'
import {
  isClockTime,
  isKeepRemindingMinutes,
  isWeekday,
  normalizeNotificationSettings
} from '@shared/reminder-settings'
import { normalizeZoomLevel } from '@shared/zoom'
import { normalizeWorkingHours } from '@shared/planning/time-blocks'
import { normalizeFocusSettings } from '@shared/focus'
import { normalizeTipsSettings } from '@shared/tips'
import { containsPath, normalizeAndResolve, pathsEqual, sanitizePath } from './paths'
import { projectAgentsPlanFirst } from '@shared/plan-first'
import { projectReviewBeforeMe } from '@shared/reviewer-runs'
import { parseTaskPrefix, prefixFromName } from '@shared/task-key'
import { t } from '@shared/i18n'
import { Refusal } from '@shared/refusal'

/**
 * Deeply merges source into target.
 * Arrays in source overwrite arrays in target.
 * @param target The target object.
 * @param source The source object.
 * @returns A new merged object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as T
  }

  if (isRecord(value)) {
    const clone: Record<string, unknown> = {}
    for (const [key, nestedValue] of Object.entries(value)) {
      clone[key] = cloneValue(nestedValue)
    }
    return clone as T
  }

  return value
}

function deepMerge<T = unknown>(target: unknown, source: unknown): T {
  if (!isRecord(target) || !isRecord(source)) {
    return cloneValue(source) as T
  }

  const result = cloneValue(target) as Record<string, unknown>
  for (const [key, sourceValue] of Object.entries(source)) {
    const targetValue = result[key]
    result[key] =
      isRecord(targetValue) && isRecord(sourceValue)
        ? deepMerge(targetValue, sourceValue)
        : cloneValue(sourceValue)
  }
  return result as T
}

/**
 * One numbered change to the shape of `config.json`. `up` edits the parsed file
 * in place, before secrets are decrypted or defaults merged in.
 *
 * Append only, and never edit one that has shipped. When a new setting must
 * keep existing users' behaviour, add a migration that writes their current
 * effective value, rather than changing `DEFAULT_CONFIG` alone.
 */
/** A project's secrets in config.json: encrypted on disk, plain in memory. */
const PROJECT_TOKEN_FIELDS = ['automationToken'] as const

export interface ConfigMigration {
  version: number
  name: string
  /** `newInstall` is true only while building a brand-new config. */
  up(config: Record<string, unknown>, context: { newInstall: boolean }): void
}

export const CONFIG_MIGRATIONS: readonly ConfigMigration[] = [
  // The shape every config had before versions existed.
  { version: 1, name: 'baseline', up: () => {} },
  {
    version: 2,
    name: 'backup-settings',
    up: (config) => {
      if (!isRecord(config.backups)) config.backups = { ...DEFAULT_BACKUP_SETTINGS }
    }
  },
  {
    // Light, Dark and System themes, density and accent (P2.1, D7, D8).
    // Existing configs keep the theme they had (every one was dark before);
    // new installs follow Windows.
    version: 3,
    name: 'appearance',
    up: (config, { newInstall }) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      const stored = THEME_SETTINGS.includes(ui.theme as ThemeSetting) ? ui.theme : 'dark'
      ui.theme = newInstall ? 'system' : stored
      if (!DENSITY_SETTINGS.includes(ui.density as DensitySetting)) ui.density = 'comfortable'
      if (!ACCENT_SETTINGS.includes(ui.accent as AccentSetting)) ui.accent = 'ostler'
      config.ui = ui
    }
  },
  {
    // "Use AI agents" (D10): agents and both local HTTP servers are opt-in for
    // new installs. Existing configs keep what they had, and both switches were
    // on by default before.
    version: 4,
    name: 'agents-opt-in',
    up: (config, { newInstall }) => {
      for (const key of ['harness', 'automationApi'] as const) {
        const section: Record<string, unknown> = isRecord(config[key]) ? config[key] : {}
        section.enabled = newInstall
          ? false
          : typeof section.enabled === 'boolean'
            ? section.enabled
            : true
        config[key] = section
      }
    }
  },
  {
    // Settings › General › "When Ostler starts" (P3.3). Everyone opened on Home
    // before, so every config starts there.
    version: 5,
    name: 'start-page',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      if (!START_PAGE_SETTINGS.includes(ui.startPage as StartPageSetting)) ui.startPage = 'home'
      config.ui = ui
    }
  },
  {
    // Estimates (P5.1, D22): every project counts in points until it chooses hours.
    version: 6,
    name: 'estimate-unit',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && !ESTIMATE_UNITS.includes(project.estimateUnit as EstimateUnit)) {
          project.estimateUnit = 'points'
        }
      }
    }
  },
  {
    // Reminders, quiet hours and per-source notifications (P5.6). Everyone
    // gets due-date reminders at 09:00, quiet hours off, and every source on.
    version: 7,
    name: 'reminders',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      const defaults = DEFAULT_CONFIG.notifications as unknown as Record<string, unknown>
      for (const key of [
        'dueReminders',
        'reminderTime',
        'quietHoursEnabled',
        'quietHoursStart',
        'quietHoursEnd',
        'onReminder',
        'onAgentQuestion',
        'onReviewWaiting',
        'onBlocker'
      ]) {
        if (typeof notifications[key] !== typeof defaults[key]) notifications[key] = defaults[key]
      }
      config.notifications = notifications
    }
  },
  {
    // "Ostler AI can read this project" and its planning profile (P7.1): every
    // project stays readable, as it was, and its profile follows the project.
    version: 8,
    name: 'project-ai',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        if (typeof project.aiAccess !== 'boolean') project.aiAccess = true
        if (!AI_PROFILE_SETTINGS.includes(project.aiProfile as AiProfileSetting)) {
          project.aiProfile = 'auto'
        }
      }
    }
  },
  {
    // Agent experience (P7.2): project conventions for coding agents (D25),
    // every project starting with none, and the built-in agent's settings.
    // The agent keeps using Ostler AI's model, and a project that never chose
    // its own auto-run still starts nothing by itself, as before.
    version: 9,
    name: 'agent-experience',
    up: (config) => {
      const harness: Record<string, unknown> = isRecord(config.harness) ? config.harness : {}
      if (typeof harness.agentProvider !== 'string') harness.agentProvider = ''
      if (typeof harness.agentModel !== 'string') harness.agentModel = ''
      if (typeof harness.maxConcurrentAgents !== 'number') harness.maxConcurrentAgents = 1
      if (typeof harness.autoRunQueued !== 'boolean') harness.autoRunQueued = false
      config.harness = harness
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && typeof project.agentConventions !== 'string') {
          project.agentConventions = ''
        }
      }
    }
  },
  {
    // First run and getting started (P8.1). A new install, or one that never
    // added a project, starts with the welcome and the checklist; someone who
    // already has projects sees neither. What's new waits for the next version
    // anyone runs, so it starts unseen.
    version: 10,
    name: 'first-run',
    up: (config, { newInstall }) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      const established =
        !newInstall && Array.isArray(config.projects) && config.projects.length > 0
      if (typeof ui.firstRunCompleted !== 'boolean') ui.firstRunCompleted = established
      if (typeof ui.lastSeenVersion !== 'string') ui.lastSeenVersion = ''
      if (!isRecord(ui.gettingStarted)) {
        ui.gettingStarted = {
          dismissed: established,
          triedView: false,
          usedSearch: false,
          sawBackups: false
        }
      }
      config.ui = ui
    }
  },
  {
    // Windows integration (P8.2): every install starts with Ostler's own title
    // bar, and with background mode, start at sign-in and the system-wide
    // Quick add key off, so closing the window still quits, as before.
    version: 11,
    name: 'desktop',
    up: (config) => {
      const desktop: Record<string, unknown> = isRecord(config.desktop) ? config.desktop : {}
      // The settings as P8.2 shipped them: later ones (Snip to task, 27) have their own migration.
      const {
        snipHotkeyEnabled: _snipOn,
        snipHotkey: _snipKey,
        ...shipped
      } = DEFAULT_DESKTOP_SETTINGS
      for (const [key, value] of Object.entries(shipped)) {
        if (typeof desktop[key] !== typeof value) desktop[key] = value
      }
      config.desktop = desktop
    }
  },
  {
    // Page zoom (P9.2): everyone starts at 100%, as before, where Chromium
    // forgot the zoom at every restart.
    version: 12,
    name: 'zoom',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      ui.zoom = normalizeZoomLevel(ui.zoom)
      config.ui = ui
    }
  },
  {
    // Updates (P10.1): every install checks at start-up and downloads in the
    // background, and stays off the beta channel.
    version: 13,
    name: 'updates',
    up: (config) => {
      const updates: Record<string, unknown> = isRecord(config.updates) ? config.updates : {}
      for (const [key, value] of Object.entries(DEFAULT_UPDATE_SETTINGS)) {
        if (typeof updates[key] !== typeof value) updates[key] = value
      }
      config.updates = updates
    }
  },
  {
    // The interface language (P11.1): everyone starts on "Match Windows",
    // which is English until Ostler has the Windows language.
    version: 14,
    name: 'language',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      if (typeof ui.language !== 'string' || ui.language === '') ui.language = 'system'
      config.ui = ui
    }
  },
  {
    // The automation API gets its own switch, independent of AI agents (R4.3,
    // D38). It listened only while both switches were on, so it stays on
    // exactly where it listened: on with agents off becomes off.
    version: 15,
    name: 'automation-api-switch',
    up: (config) => {
      const harness = isRecord(config.harness) ? config.harness : {}
      const automation: Record<string, unknown> = isRecord(config.automationApi)
        ? config.automationApi
        : {}
      automation.enabled = harness.enabled === true && automation.enabled === true
      config.automationApi = automation
    }
  },
  {
    // A project's own effort for the built-in agent (R5.2, D42). A project
    // that chose its own model ran it with the provider's default effort,
    // so every such project starts there.
    version: 16,
    name: 'project-agent-effort',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project) || !isRecord(project.autoDispatch)) continue
        if (!isAIEffortLevel(project.autoDispatch.defaultEffort)) {
          project.autoDispatch.defaultEffort = ''
        }
      }
    }
  },
  {
    // Run history, usage and limits (R5.3, D43): no prices and no limits, so
    // nobody's costs or agents change until they set them.
    version: 17,
    name: 'agent-prices-and-limits',
    up: (config) => {
      const harness: Record<string, unknown> = isRecord(config.harness) ? config.harness : {}
      harness.modelPrices = normalizeModelPrices(harness.modelPrices)
      config.harness = harness
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        project.agentLimits = normalizeAgentLimits(project.agentLimits)
      }
    }
  },
  {
    // GitHub links (R4.4, D40): no token, and no project has a repository,
    // so nothing is fetched from GitHub until the person sets it up.
    version: 18,
    name: 'github',
    up: (config) => {
      const github: Record<string, unknown> = isRecord(config.github) ? config.github : {}
      if (typeof github.token !== 'string') github.token = ''
      config.github = github
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        if (typeof project.githubRepository !== 'string') project.githubRepository = ''
      }
    }
  },
  {
    // Harness and automation tokens are encrypted at rest, like AI keys. A
    // token already encrypted is left alone. Without secure storage a plain
    // token stays as it is and keeps working (openSecret).
    version: 19,
    name: 'encrypt-project-tokens',
    up: (config) => {
      if (!Array.isArray(config.projects) || !isEncryptionAvailable()) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        for (const field of PROJECT_TOKEN_FIELDS) {
          const value = project[field]
          if (typeof value === 'string' && value !== '' && !isEncryptedSecret(value)) {
            project[field] = encryptApiKey(value)
          }
        }
      }
    }
  },
  {
    // Ostler AI reads the project folder (simplify pass §4): every enabled
    // project is readable, so the per-project switch goes, and the files it
    // reads fit in a 100,000-token context unless the person changes it.
    version: 20,
    name: 'ai-reads-project-files',
    up: (config) => {
      const ai: Record<string, unknown> = isRecord(config.ai) ? config.ai : {}
      if (typeof ai.contextTokens !== 'number') ai.contextTokens = 100_000
      config.ai = ai
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project)) delete project.aiAccess
      }
    }
  },
  {
    // Agents work in copies in the person's own repository (simplify pass):
    // each run has its own password, so the project password goes, and so do
    // commit rules and the two auto-dispatch switches -- ready work always
    // goes to the queue, and a run that changed nothing shows "Close". The
    // history keeps restore points 30 days and saves the person's edits.
    version: 21,
    name: 'agent-copies-and-history',
    up: (config) => {
      const history: Record<string, unknown> = isRecord(config.history) ? config.history : {}
      if (typeof history.retentionDays !== 'number') history.retentionDays = 30
      if (typeof history.saveMyEdits !== 'boolean') history.saveMyEdits = true
      config.history = history
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        delete project.harnessToken
        delete project.harnessCommitRules
        if (isRecord(project.autoDispatch)) {
          delete project.autoDispatch.autoQueueReadyWork
          delete project.autoDispatch.autoAcceptNoChangeSessions
        }
      }
    }
  },
  {
    // Backups in a second place (N6.1, N44): no folder until the person
    // chooses one, and no copy made or failed yet.
    version: 22,
    name: 'backup-second-place',
    up: (config) => {
      const backups: Record<string, unknown> = isRecord(config.backups)
        ? config.backups
        : { ...DEFAULT_BACKUP_SETTINGS }
      if (typeof backups.copyTo !== 'string') backups.copyTo = null
      if (typeof backups.lastCopiedAt !== 'number') backups.lastCopiedAt = null
      if (typeof backups.copyFailedAt !== 'number') backups.copyFailedAt = null
      config.backups = backups
    }
  },
  {
    // Areas and project icons (N5.1, N36): no areas, so the sidebar stays one
    // list, and no project has an area or an icon until the person sets one.
    version: 23,
    name: 'areas-and-project-icons',
    up: (config) => {
      config.areas = normalizeAreas(config.areas)
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        if (typeof project.areaId !== 'string') project.areaId = null
        if (typeof project.icon !== 'string') project.icon = null
      }
    }
  },
  {
    // Weekly review reminder (N1.5, N13): off for everyone, new installs too,
    // with 16:00 ready for when the person picks a day.
    version: 24,
    name: 'weekly-review-reminder',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (!isWeekday(notifications.weeklyReviewDay)) notifications.weeklyReviewDay = null
      if (!isClockTime(notifications.weeklyReviewTime)) notifications.weeklyReviewTime = '16:00'
      config.notifications = notifications
    }
  },
  {
    // Keep reminding (N1.7, N15): a reminder that keeps reminding comes back
    // every 15 minutes unless the person chooses otherwise.
    version: 25,
    name: 'keep-reminding-interval',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (!isKeepRemindingMinutes(notifications.keepRemindingMinutes))
        notifications.keepRemindingMinutes = 15
      config.notifications = notifications
    }
  },
  {
    // Working hours (N3.4a, N28): the Calendar's Week opens on 09:00 to
    // 17:00 and shades the rest, for everyone, new installs too.
    version: 26,
    name: 'working-hours',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      ui.workingHours = normalizeWorkingHours(ui.workingHours)
      config.ui = ui
    }
  },
  {
    // Snip to task (N4.2a, N32): its system-wide key is off for everyone, new
    // installs too, with Ctrl+Alt+S ready for when the person turns it on.
    version: 27,
    name: 'snip-to-task-key',
    up: (config) => {
      const desktop: Record<string, unknown> = isRecord(config.desktop) ? config.desktop : {}
      if (typeof desktop.snipHotkeyEnabled !== 'boolean') desktop.snipHotkeyEnabled = false
      if (!isValidHotkey(desktop.snipHotkey)) desktop.snipHotkey = 'Ctrl+Alt+S'
      config.desktop = desktop
    }
  },
  {
    // A board of projects (N5.3, N38): every project starts Active, and the
    // board's four columns keep their default names until renamed.
    version: 28,
    name: 'project-stages',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      ui.projectStageNames = normalizeProjectStageNames(ui.projectStageNames)
      config.ui = ui
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        project.stage = normalizeProjectStage(project.stage)
      }
    }
  },
  {
    // Status updates (N5.5, N40): every project's reminder to post one
    // starts off, on Mondays when it is turned on.
    version: 29,
    name: 'status-update-reminder',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        project.updateReminder = normalizeUpdateReminder(project.updateReminder)
      }
    }
  },
  {
    // Approve the plan (N9.3b, N61): every project's Agents plan first starts
    // off, so no run waits on a plan until the person asks for one.
    version: 30,
    name: 'agents-plan-first',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project) || !isRecord(project.autoDispatch)) continue
        if (typeof project.autoDispatch.agentsPlanFirst !== 'boolean')
          project.autoDispatch.agentsPlanFirst = false
      }
    }
  },
  {
    // Try it (N9.4, N62): no project has a try command until the person sets
    // one, and nobody has seen its warning yet.
    version: 31,
    name: 'try-it',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        if (typeof project.tryCommand !== 'string') project.tryCommand = ''
        if (typeof project.tryItWarningSeen !== 'boolean') project.tryItWarningSeen = false
      }
    }
  },
  {
    // Conventions that learn (N9.6a): every project starts with no lessons.
    version: 32,
    name: 'project-lessons',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && !Array.isArray(project.agentLessons)) project.agentLessons = []
      }
    }
  },
  {
    // Task IDs (N9.8a, N66): every project gets a prefix from its name, made
    // unique among projects in the order they are listed.
    version: 33,
    name: 'task-prefixes',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      const taken: string[] = []
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        const own = parseTaskPrefix(project.taskPrefix)
        project.taskPrefix =
          own !== null && !taken.includes(own)
            ? own
            : prefixFromName(typeof project.name === 'string' ? project.name : '', taken)
        taken.push(project.taskPrefix as string)
      }
    }
  },
  {
    // Triage (N4.3a, N33): every project's Triage new captures starts off.
    version: 34,
    name: 'triage-captures',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && typeof project.triageCaptures !== 'boolean')
          project.triageCaptures = false
      }
    }
  },
  {
    // Focus (N3.5, N29): 25 and 50 minutes offered, a 5-minute break and the
    // chime on, for everyone, new installs too.
    version: 35,
    name: 'focus-timer',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      notifications.focus = normalizeFocusSettings(notifications.focus)
      config.notifications = notifications
    }
  },
  {
    // Progress and your year (N3.6, N30): Show my progress starts off, for
    // everyone, new installs too.
    version: 36,
    name: 'show-progress',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      if (typeof ui.showProgress !== 'boolean') ui.showProgress = false
      config.ui = ui
    }
  },
  {
    // Pop out a view (N5.8a, N43): no pop-out windows remembered yet, for
    // everyone, new installs too.
    version: 37,
    name: 'pop-out-windows',
    up: (config) => {
      config.popOuts = normalizePopOutSettings(config.popOuts)
    }
  },
  {
    // Sticky task on the desktop (N5.8b, N43): no task pinned yet, for
    // everyone, new installs too.
    version: 38,
    name: 'sticky-tasks',
    up: (config) => {
      config.stickyTasks = normalizeStickyTaskSettings(config.stickyTasks)
    }
  },
  {
    // Reviewer notes in Review changes (N9.5b, N63): every project's Review
    // agent work before me starts off, so no run starts a second one until
    // the person asks for it.
    version: 39,
    name: 'review-before-me',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project) || !isRecord(project.autoDispatch)) continue
        if (typeof project.autoDispatch.reviewBeforeMe !== 'boolean')
          project.autoDispatch.reviewBeforeMe = false
      }
    }
  },
  {
    // How much to show (interface levels) was removed: every view and
    // control shows for everyone, so the saved level goes.
    version: 40,
    name: 'interface-level',
    up: (config) => {
      if (isRecord(config.ui)) delete config.ui.interfaceLevel
    }
  },
  {
    // Tips and the walkthrough: on for everyone, none dismissed yet. They
    // start in the sample project, so an existing install sees them only there.
    version: 41,
    name: 'tips',
    up: (config) => {
      const ui: Record<string, unknown> = isRecord(config.ui) ? config.ui : {}
      ui.tips = normalizeTipsSettings(ui.tips)
      config.ui = ui
    }
  },
  {
    // Nexus Dashboard was renamed Ostler: secrets sealed under the old prefix
    // are relabelled (the encrypted part is the same), Nexus AI's actor token
    // becomes Ostler AI's, and the sample project takes its new name.
    version: 42,
    name: 'ostler-names',
    up: (config) => {
      const rename = (value: unknown): unknown => {
        if (typeof value === 'string') {
          if (value.startsWith(LEGACY_NAMES.secretPrefix))
            return `ostler-secure:v1:${value.slice(LEGACY_NAMES.secretPrefix.length)}`
          return value === 'nexus-ai' ? 'ostler-ai' : value
        }
        if (Array.isArray(value)) return value.map(rename)
        if (isRecord(value)) {
          for (const key of Object.keys(value)) value[key] = rename(value[key])
        }
        return value
      }
      rename(config)
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && project.name === 'Welcome to Nexus')
          project.name = BRAND.sampleProjectName
      }
    }
  },
  {
    // The sample project's name says it is a demo. It is found by its name,
    // so the one already made takes the new name too.
    version: 43,
    name: 'demo-project-name',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (isRecord(project) && project.name === 'Welcome to Ostler')
          project.name = BRAND.sampleProjectName
      }
    }
  },
  {
    // Demos made before they were marked: known by their names then. A copy
    // opened from a backup ("Backup copy of …", "… (from backup)") is no demo.
    version: 44,
    name: 'mark-demo-projects',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      const kinds: Record<string, string> = {
        'Welcome to Ostler (Demo Project)': 'simple',
        'Harbour Café refit (Advanced Demo)': 'advanced'
      }
      for (const project of config.projects) {
        if (isRecord(project) && typeof project.name === 'string' && kinds[project.name])
          project.demo = kinds[project.name]
      }
    }
  },
  {
    // Undo history: every change the person makes is kept 30 days by default.
    version: 45,
    name: 'undo-history-days',
    up: (config) => {
      const history: Record<string, unknown> = isRecord(config.history) ? config.history : {}
      if (typeof history.keepChangesDays !== 'number') history.keepChangesDays = 30
      config.history = history
    }
  },
  {
    // A task another person assigns to you raises a notice: on (people and devices, D11).
    version: 46,
    name: 'assigned-to-me-notice',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (typeof notifications.onAssignedToMe !== 'boolean') notifications.onAssignedToMe = true
      config.notifications = notifications
    }
  },
  {
    // Email invites (MOP-4): no email server until the person sets one up.
    version: 47,
    name: 'email-server',
    up: (config) => {
      const email: Record<string, unknown> = isRecord(config.email) ? config.email : {}
      const defaults = DEFAULT_CONFIG.email as unknown as Record<string, unknown>
      for (const [key, value] of Object.entries(defaults)) {
        if (typeof email[key] !== typeof value) email[key] = value
      }
      config.email = email
    }
  },
  {
    // Nested projects (MOP-32): every project starts at the top level.
    version: 48,
    name: 'nested-projects',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        if (typeof project.parentProjectId !== 'string') project.parentProjectId = null
      }
    }
  },
  {
    // Nested projects are gone (replaced by sub-projects): every project is top level.
    version: 49,
    name: 'remove-nested-projects',
    up: (config) => {
      if (!Array.isArray(config.projects)) return
      for (const project of config.projects) {
        if (!isRecord(project)) continue
        delete project.parentProjectId
      }
    }
  },
  {
    // A comment that mentions you raises a notice: on (prompt 14).
    version: 50,
    name: 'mentioned-notice',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (typeof notifications.onMentioned !== 'boolean') notifications.onMentioned = true
      config.notifications = notifications
    }
  },
  {
    // A followed task that someone else changes raises a notice: on (prompt 15).
    version: 51,
    name: 'followed-task-notice',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (typeof notifications.onFollowedTaskChanged !== 'boolean')
        notifications.onFollowedTaskChanged = true
      config.notifications = notifications
    }
  },
  {
    // A sign-off asked of you, or answered, raises a notice: on (prompt 17).
    version: 52,
    name: 'sign-off-notice',
    up: (config) => {
      const notifications: Record<string, unknown> = isRecord(config.notifications)
        ? config.notifications
        : {}
      if (typeof notifications.onSignOff !== 'boolean') notifications.onSignOff = true
      config.notifications = notifications
    }
  }
]

export const LATEST_CONFIG_VERSION = CONFIG_MIGRATIONS[CONFIG_MIGRATIONS.length - 1].version

/** Applies every pending config migration to `raw` and stamps the version. */
function applyConfigMigrations(
  raw: Record<string, unknown>,
  from: number,
  newInstall = false
): void {
  for (const migration of CONFIG_MIGRATIONS) {
    if (migration.version > from) migration.up(raw, { newInstall })
  }
  raw.configVersion = LATEST_CONFIG_VERSION
}

/** The built-in agent's settings within their bounds (P7.2). */
function normalizeAgentSettings(harness: OstlerConfig['harness']): OstlerConfig['harness'] {
  const concurrency = Math.floor(Number(harness.maxConcurrentAgents))
  return {
    ...harness,
    agentProvider: typeof harness.agentProvider === 'string' ? harness.agentProvider.trim() : '',
    agentModel: typeof harness.agentModel === 'string' ? harness.agentModel.trim() : '',
    agentEffort: isAIEffortLevel(harness.agentEffort) ? harness.agentEffort : '',
    maxConcurrentAgents: Number.isFinite(concurrency) ? Math.min(4, Math.max(1, concurrency)) : 1,
    autoRunQueued: harness.autoRunQueued === true,
    modelPrices: normalizeModelPrices(harness.modelPrices)
  }
}

/** A new install's config: the defaults, after every migration. */
function freshConfig(): OstlerConfig {
  const raw: Record<string, unknown> = {}
  applyConfigMigrations(raw, 0, true)
  return deepMerge<OstlerConfig>(DEFAULT_CONFIG, raw)
}

/**
 * A JSON-based configuration store for Ostler.
 */
export class ConfigStore {
  private configPath: string
  private config: OstlerConfig

  /**
   * Initializes the ConfigStore.
   * @param configPath The absolute path where the config JSON should be stored.
   */
  constructor(configPath: string) {
    this.configPath = configPath
    this.config = this.load()
  }

  /**
   * Loads the configuration from disk, applying defaults and decrypting API keys.
   * @returns The loaded OstlerConfig.
   */
  private load(): OstlerConfig {
    if (!fs.existsSync(this.configPath)) {
      this.config = freshConfig()
      this.save()
      return this.config
    }

    let parsed: Partial<OstlerConfig>
    try {
      parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf-8')) as Partial<OstlerConfig>
    } catch (error) {
      // The config holds every watched project. Never let an unreadable file
      // turn into a silent reset that the next save writes over the top of --
      // keep the original bytes aside so they can be recovered by hand.
      this.quarantineUnreadableConfig(error)
      this.config = freshConfig()
      this.save()
      return this.config
    }

    try {
      let needsSave = this.migrate(parsed as Record<string, unknown>)

      // Every stored secret (the AI key, the GitHub token, each project's
      // harness and automation tokens) is opened by one rule: encrypted ones
      // are decrypted, plain ones kept (saved while Windows could not encrypt)
      // and saved again so they are encrypted now that it can. One that
      // cannot be opened (secure storage unavailable, or encrypted by a
      // different OS user) costs only that secret, not the project list.
      const openStored = (value: string, what: string): string | undefined => {
        try {
          const opened = openSecret(value)
          if (!isEncryptedSecret(value) && isEncryptionAvailable()) needsSave = true
          return opened
        } catch (error) {
          console.error(`Stored ${what} could not be decrypted; continuing without it:`, error)
          return undefined
        }
      }
      if (parsed.ai?.apiKey) parsed.ai.apiKey = openStored(parsed.ai.apiKey, 'API key') ?? ''
      // The same rule for the GitHub token (R4.4).
      if (parsed.github?.token) {
        parsed.github.token = openStored(parsed.github.token, 'GitHub token') ?? ''
      }
      // And for the email server's password (MOP-4).
      if (parsed.email?.password) {
        parsed.email.password = openStored(parsed.email.password, 'email password') ?? ''
      }
      // And for the automation token: one that cannot be opened is dropped,
      // and the person makes a new one.
      if (Array.isArray(parsed.projects)) {
        for (const project of parsed.projects) {
          if (!isRecord(project)) continue
          for (const field of PROJECT_TOKEN_FIELDS) {
            const value = project[field]
            if (typeof value !== 'string' || value === '') continue
            const opened = openStored(value, field)
            if (opened !== undefined) project[field] = opened
            else {
              delete project[field]
              needsSave = true
            }
          }
        }
      }

      // Merge with defaults to ensure all fields exist
      const merged = deepMerge<OstlerConfig>(DEFAULT_CONFIG, parsed)
      // Configs saved before the vision setting, or holding an unknown value,
      // fall back to 'auto'.
      if (!AI_VISION_SETTINGS.includes(merged.ai.vision)) merged.ai.vision = 'auto'
      if (merged.ai.effort !== '' && !isAIEffortLevel(merged.ai.effort)) merged.ai.effort = ''
      merged.backups = normalizeBackupSettings(merged.backups)
      merged.desktop = normalizeDesktopSettings(merged.desktop)
      merged.updates = normalizeUpdateSettings(merged.updates)
      merged.notifications.focus = normalizeFocusSettings(merged.notifications.focus)
      merged.areas = normalizeAreas(merged.areas)
      merged.ui.projectStageNames = normalizeProjectStageNames(merged.ui.projectStageNames)
      merged.popOuts = normalizePopOutSettings(merged.popOuts)
      merged.stickyTasks = normalizeStickyTaskSettings(merged.stickyTasks)
      const areaIds = new Set(merged.areas.map((area) => area.id))
      for (const project of merged.projects) {
        // An area that went away, or an icon this version does not know,
        // reads as none rather than breaking the sidebar.
        if (project.areaId && !areaIds.has(project.areaId)) project.areaId = null
        project.stage = normalizeProjectStage(project.stage)
        project.updateReminder = normalizeUpdateReminder(project.updateReminder)
        try {
          project.icon = normalizeProjectIcon(project.icon)
        } catch {
          project.icon = null
        }
        // Configs written before folders were optional always hold a string;
        // an empty one means "no folder" (D4). No migration: a real path stays.
        if (projectFolder(project) === null && project.path !== null) {
          project.path = null
          needsSave = true
        }
      }
      if (needsSave) this.save(merged)

      return merged
    } catch (error) {
      // Structurally wrong contents (e.g. `projects` is not an array). Same
      // rule as unparseable JSON: keep the original file before replacing it.
      this.quarantineUnreadableConfig(error)
      this.config = freshConfig()
      this.save()
      return this.config
    }
  }

  /**
   * Runs pending config migrations on the parsed file. Before the first change,
   * the file as it was is copied to
   * `<dataDir>/backups/pre-migration-config-v<from>-v<to>-<timestamp>.json`. If
   * that copy fails, nothing is migrated this time. Returns whether `raw` changed.
   */
  private migrate(raw: Record<string, unknown>): boolean {
    const from = typeof raw.configVersion === 'number' ? raw.configVersion : 0
    if (from >= LATEST_CONFIG_VERSION) return false
    try {
      const backupDir = path.join(path.dirname(this.configPath), 'backups')
      fs.mkdirSync(backupDir, { recursive: true })
      fs.copyFileSync(
        this.configPath,
        path.join(
          backupDir,
          `pre-migration-config-v${from}-v${LATEST_CONFIG_VERSION}-${backupTimestamp()}.json`
        )
      )
    } catch (error) {
      console.error('Could not back up config.json before updating it; leaving it as it is:', error)
      return false
    }
    applyConfigMigrations(raw, from)
    return true
  }

  /**
   * Moves a config file Ostler could not read to a timestamped sibling before
   * defaults are written over it, and reports where it went. Losing the
   * watched-project list to a transient read error is not recoverable
   * otherwise; the copy is.
   */
  private quarantineUnreadableConfig(error: unknown): void {
    const backupPath = `${this.configPath}.corrupt-${Date.now()}`
    try {
      fs.renameSync(this.configPath, backupPath)
      console.error(
        `Failed to load config (${error instanceof Error ? error.message : String(error)}). ` +
          `The previous file was kept at ${backupPath}; starting from defaults.`
      )
    } catch (renameError) {
      console.error(
        `Failed to load config (${error instanceof Error ? error.message : String(error)}) ` +
          `and could not preserve it: ${
            renameError instanceof Error ? renameError.message : String(renameError)
          }`
      )
    }
  }

  /**
   * Saves the configuration to disk atomically, encrypting the API key.
   */
  private save(config: OstlerConfig = this.config): void {
    try {
      const configToSave = deepMerge<OstlerConfig>({}, config)

      // Encrypt every secret before saving; when Windows cannot, it is kept as
      // it is (sealSecret) so it keeps working after a restart.
      if (configToSave.ai?.apiKey) configToSave.ai.apiKey = sealSecret(configToSave.ai.apiKey)
      if (configToSave.github?.token) {
        configToSave.github.token = sealSecret(configToSave.github.token)
      }
      if (configToSave.email?.password) {
        configToSave.email.password = sealSecret(configToSave.email.password)
      }
      for (const project of configToSave.projects ?? []) {
        for (const field of PROJECT_TOKEN_FIELDS) {
          const value = project[field]
          if (value) project[field] = sealSecret(value)
        }
      }

      const tempPath = `${this.configPath}.${randomBytes(6).toString('hex')}.tmp`
      const dir = path.dirname(this.configPath)

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }

      try {
        fs.writeFileSync(tempPath, JSON.stringify(configToSave, null, 2), 'utf-8')
        fs.renameSync(tempPath, this.configPath)
      } catch (error) {
        // A half-written temp file is never the config, but leaving one
        // behind on every failed save slowly fills the data directory.
        fs.rmSync(tempPath, { force: true })
        throw error
      }
    } catch (error) {
      console.error('Failed to save config:', error)
      throw error
    }
  }

  private projectsChangedListener: ((projectId: string) => void) | null = null

  /**
   * Called after the project list or any project's config is saved, with the
   * project that changed. The one place main learns of it, whichever caller
   * made the change (IPC, the new-project wizard, the automation API).
   */
  public setProjectsChangedListener(listener: ((projectId: string) => void) | null): void {
    this.projectsChangedListener = listener
  }

  private configChangedListener: (() => void) | null = null

  /**
   * Called after `update` saves a settings change (theme, AI, agents, …), so
   * the renderer can re-read what its feature switches depend on.
   */
  public setConfigChangedListener(listener: (() => void) | null): void {
    this.configChangedListener = listener
  }

  private projectsChanged(projectId: string): void {
    try {
      this.projectsChangedListener?.(projectId)
    } catch (error) {
      console.error('Projects-changed listener failed:', error)
    }
  }

  /**
   * Retrieves the current configuration.
   * @returns The current OstlerConfig.
   */
  public get(): OstlerConfig {
    return this.withPolicy(this.config)
  }

  /**
   * What the person set, without the organisation's overlay `get` adds. Settings sync reads this,
   * so that a policy's switch is never sent to another device as the person's own choice.
   */
  public getOwn(): OstlerConfig {
    return this.config
  }

  /**
   * The organisation's switches (integrations phase 7): AI or agents off,
   * whatever Settings says. Laid over what `get` returns, never saved, so
   * the person's own choice comes back if the policy goes.
   */
  public setPolicy(policy: { disableAi: boolean; disableAgents: boolean }): void {
    this.policy = policy.disableAi || policy.disableAgents ? { ...policy } : null
  }

  private policy: { disableAi: boolean; disableAgents: boolean } | null = null

  private withPolicy(config: OstlerConfig): OstlerConfig {
    if (!this.policy) return config
    return {
      ...config,
      ai: this.policy.disableAi ? { ...config.ai, model: '' } : config.ai,
      harness: this.policy.disableAgents ? { ...config.harness, enabled: false } : config.harness
    }
  }

  /**
   * Updates the configuration with the given partial updates.
   * @param updates The updates to apply.
   * @returns The newly updated OstlerConfig.
   */
  public update(updates: OstlerConfigUpdate): OstlerConfig {
    const nextConfig = deepMerge<OstlerConfig>(this.config, updates)
    // What the policy sets stays as the person left it underneath.
    if (this.policy?.disableAi) nextConfig.ai.model = this.config.ai.model
    if (this.policy?.disableAgents) nextConfig.harness.enabled = this.config.harness.enabled
    if (!AI_VISION_SETTINGS.includes(nextConfig.ai.vision)) nextConfig.ai.vision = 'auto'
    if (nextConfig.ai.effort !== '' && !isAIEffortLevel(nextConfig.ai.effort))
      nextConfig.ai.effort = ''
    nextConfig.backups = normalizeBackupSettings(nextConfig.backups)
    nextConfig.desktop = normalizeDesktopSettings(nextConfig.desktop)
    nextConfig.updates = normalizeUpdateSettings(nextConfig.updates)
    nextConfig.notifications = normalizeNotificationSettings(nextConfig.notifications)
    nextConfig.harness = normalizeAgentSettings(nextConfig.harness)
    nextConfig.popOuts = normalizePopOutSettings(nextConfig.popOuts)
    nextConfig.stickyTasks = normalizeStickyTaskSettings(nextConfig.stickyTasks)
    nextConfig.ui = {
      ...nextConfig.ui,
      zoom: normalizeZoomLevel(nextConfig.ui.zoom),
      workingHours: normalizeWorkingHours(nextConfig.ui.workingHours),
      projectStageNames: normalizeProjectStageNames(nextConfig.ui.projectStageNames),
      showProgress: nextConfig.ui.showProgress === true,
      tips: normalizeTipsSettings(nextConfig.ui.tips)
    }
    this.save(nextConfig)
    this.config = nextConfig
    try {
      this.configChangedListener?.()
    } catch (error) {
      console.error('Config-changed listener failed:', error)
    }
    return this.withPolicy(nextConfig)
  }

  /**
   * Retrieves the list of watched projects.
   * @returns An array of WatchedProject.
   */
  public getProjects(): WatchedProject[] {
    return this.config.projects
  }

  /**
   * Registers a project. `folder` is an already validated, resolved folder
   * (`validateProjectFolder`), or null for a project that lives only in Ostler.
   * Creating projects goes through `ProjectScaffoldService.createProject`,
   * which owns the folder choices; this only records the result.
   */
  public registerProject(details: {
    name: string
    folder: string | null
    color?: string
    notes?: string
    tags?: string[]
    /** Chosen in advance when the project's records are written first (P5.8). */
    id?: string
    estimateUnit?: EstimateUnit
    icon?: WatchedProject['icon']
    /** A project file's task prefix (N9.8a): kept when no other project uses it. */
    taskPrefix?: string
    /** Set only when the project is made from a demo's built-in package. */
    demo?: DemoKind
    /** The stage to start in, checked by `parseProjectStage`; left out, Active. */
    stage?: ProjectStage
  }): WatchedProject {
    if (details.id !== undefined && this.config.projects.some((p) => p.id === details.id))
      throw new Error('A project with that id already exists')
    const stage =
      details.stage === undefined ? DEFAULT_PROJECT_STAGE : parseProjectStage(details.stage)
    const folder = details.folder === null ? null : this.validateProjectFolder(details.folder)
    const color = details.color || PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)]

    const newProject: WatchedProject = {
      id: details.id ?? uuidv4(),
      name: details.name,
      path: folder,
      color,
      enabled: true,
      customIgnorePatterns: [],
      notes: details.notes ?? '',
      tags: details.tags ?? [],
      addedAt: Date.now(),
      lastActivity: null,
      estimateUnit: details.estimateUnit === 'hours' ? 'hours' : 'points',
      aiProfile: 'auto',
      agentConventions: '',
      agentLimits: { tokensPerDay: null, tokensPerMonth: null },
      githubRepository: '',
      areaId: null,
      icon: details.icon ?? null,
      stage,
      updateReminder: { ...DEFAULT_UPDATE_REMINDER },
      tryCommand: '',
      tryItWarningSeen: false,
      triageCaptures: false,
      agentLessons: [],
      taskPrefix: this.freeTaskPrefix(details.name, details.taskPrefix),
      ...(details.demo ? { demo: details.demo } : {})
    }

    this.config.projects.push(newProject)
    this.save()
    this.projectsChanged(newProject.id)
    return newProject
  }

  /**
   * A new project's task prefix (N9.8a): `wanted` when it is one and no other
   * project uses it, else one from the name, made unique.
   */
  private freeTaskPrefix(name: string, wanted?: string): string {
    const taken = this.config.projects.map((project) => project.taskPrefix ?? '')
    const own = parseTaskPrefix(wanted)
    return own !== null && !taken.includes(own) ? own : prefixFromName(name, taken)
  }

  /**
   * Checks that `folderPath` can be a project's folder and returns it resolved:
   * it exists, is a directory, and neither is, contains nor sits inside another
   * project's folder. `forProjectId` is the project being linked, which may
   * keep the folder it already has.
   */
  public validateProjectFolder(folderPath: string, forProjectId?: string): string {
    if (typeof folderPath !== 'string' || folderPath.trim() === '') {
      throw new Error('Choose a folder.')
    }
    const resolvedPath = normalizeAndResolve(sanitizePath(folderPath))
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Project path does not exist: ${resolvedPath}`)
    }
    if (!fs.statSync(resolvedPath).isDirectory()) {
      throw new Error(`Project path is not a directory: ${resolvedPath}`)
    }
    this.assertNoWatchedOverlap(resolvedPath, forProjectId)
    return resolvedPath
  }

  /**
   * Links (`folder` set, already validated) or unlinks (`null`) a project's
   * folder. The rules about agent work live in `ProjectFolderService`.
   */
  public setProjectFolder(id: string, folder: string | null): WatchedProject {
    const project = this.config.projects.find((p) => p.id === id)
    if (!project) throw new Error(`Project with ID ${id} not found`)
    project.path = folder
    this.save()
    this.projectsChanged(project.id)
    return project
  }

  /** The palette new projects draw their color from. */
  public getProjectColors(): string[] {
    return [...PROJECT_COLORS]
  }

  /**
   * Throws when `resolvedPath` is, contains, or sits inside a watched project.
   * Exposed so a folder can be vetted before anything is created on disk.
   */
  public assertNoWatchedOverlap(resolvedPath: string, exceptProjectId?: string): void {
    // Overlapping roots would give one directory two project IDs, two
    // watchers, and two independent harness state directories, with nothing
    // in the UI to tell the copies apart.
    for (const existing of this.config.projects) {
      if (existing.id === exceptProjectId) continue
      const existingFolder = projectFolder(existing)
      if (existingFolder === null) continue
      const existingPath = normalizeAndResolve(existingFolder)
      if (pathsEqual(existingPath, resolvedPath)) {
        throw new Error(`This folder is already a project: "${existing.name}".`)
      }
      if (containsPath(existingPath, resolvedPath)) {
        throw new Error(
          `This folder is inside "${existing.name}" (${existingFolder}), which is already being watched. Remove that project first, or pick a folder outside it.`
        )
      }
      if (containsPath(resolvedPath, existingPath)) {
        throw new Error(
          `This folder contains "${existing.name}" (${existingFolder}), which is already being watched. Remove that project first, or pick a folder that does not contain it.`
        )
      }
    }
  }

  public generateAutomationToken(id: string): WatchedProject {
    const project = this.config.projects.find((p) => p.id === id)
    if (!project) throw new Error(`Project with ID ${id} not found`)
    project.automationToken = randomBytes(24).toString('hex')
    this.save()
    this.projectsChanged(project.id)
    return project
  }

  public revokeAutomationToken(id: string): WatchedProject {
    const project = this.config.projects.find((p) => p.id === id)
    if (!project) throw new Error(`Project with ID ${id} not found`)
    delete project.automationToken
    this.save()
    this.projectsChanged(project.id)
    return project
  }

  /**
   * Removes a project by its ID.
   * @param id The ID of the project to remove.
   */
  public removeProject(id: string): void {
    const index = this.config.projects.findIndex((p) => p.id === id)
    if (index !== -1) {
      this.config.projects.splice(index, 1)
      this.save()
      this.projectsChanged(id)
    }
  }

  /**
   * Puts the projects in `orderedIds` in that order: the sidebar's order is
   * the order of `config.projects`. The ids must be distinct and registered.
   * A subset is allowed (the sidebar lists enabled projects only); the named
   * projects take the positions they already held between them, so projects
   * left out keep their places.
   */
  public reorderProjects(orderedIds: string[]): WatchedProject[] {
    if (!Array.isArray(orderedIds) || orderedIds.some((id) => typeof id !== 'string')) {
      throw new Error('Project order must be a list of project ids')
    }
    if (new Set(orderedIds).size !== orderedIds.length) {
      throw new Error('Project order lists a project twice')
    }
    const byId = new Map(this.config.projects.map((project) => [project.id, project]))
    const unknown = orderedIds.find((id) => !byId.has(id))
    if (unknown !== undefined) throw new Error(`Project with ID ${unknown} not found`)

    const named = new Set(orderedIds)
    const queue = orderedIds.map((id) => byId.get(id)!)
    const next = this.config.projects.map((project) =>
      named.has(project.id) ? queue.shift()! : project
    )
    if (next.every((project, index) => project === this.config.projects[index])) {
      return this.config.projects
    }
    this.config.projects = next
    this.save()
    this.projectsChanged(orderedIds[0])
    return this.config.projects
  }

  /**
   * Updates a specific project.
   * @param id The ID of the project to update.
   * @param updates The fields to update on the project.
   * @returns The updated WatchedProject.
   */
  /**
   * Whether this PC is a Viewer of a shared project (set by the sync service). A Viewer's PC
   * refuses changes to the settings the project's members share (SHARED_PROJECT_FIELDS).
   */
  public isViewerOf: ((projectId: string) => boolean) | null = null

  /**
   * Changes a project's settings. `received` is for settings that arrived from another member
   * of a shared project, which apply even on a Viewer's PC.
   */
  public updateProject(
    id: string,
    updates: Partial<WatchedProject>,
    options: { received?: boolean } = {}
  ): WatchedProject {
    const project = this.config.projects.find((p) => p.id === id)
    if (!project) {
      throw new Error(`Project with ID ${id} not found`)
    }
    if (!options.received && this.isViewerOf?.(id)) {
      const changes = SHARED_PROJECT_FIELDS.some(
        (field) =>
          updates[field] !== undefined &&
          JSON.stringify(updates[field]) !== JSON.stringify(project[field] ?? null)
      )
      if (changes) throw new Refusal(t('errors:sharing.viewerSettings'))
    }

    if (
      updates.estimateUnit !== undefined &&
      !ESTIMATE_UNITS.includes(updates.estimateUnit as EstimateUnit)
    ) {
      throw new Error('Estimates count in points or hours')
    }
    if (
      updates.aiProfile !== undefined &&
      !AI_PROFILE_SETTINGS.includes(updates.aiProfile as AiProfileSetting)
    ) {
      throw new Error('The AI profile is Auto, Software or General')
    }
    if (updates.agentConventions !== undefined) {
      if (typeof updates.agentConventions !== 'string') {
        throw new Error('Project conventions are text')
      }
      if (updates.agentConventions.length > MAX_PROJECT_CONVENTIONS_LENGTH) {
        throw new Error(
          `Project conventions can be at most ${MAX_PROJECT_CONVENTIONS_LENGTH} characters`
        )
      }
    }
    if (updates.taskPrefix !== undefined) {
      // The one check for a task prefix (N9.8a), whichever surface changes it.
      const taskPrefix = parseTaskPrefix(updates.taskPrefix)
      if (taskPrefix === null) throw new Error(t('errors:taskKey.prefixInvalid'))
      const owner = this.config.projects.find(
        (other) => other.id !== id && other.taskPrefix === taskPrefix
      )
      if (owner) throw new Error(t('errors:taskKey.prefixTaken', { name: owner.name }))
      updates = { ...updates, taskPrefix }
    }
    if (updates.agentLessons !== undefined) {
      // The one check for lessons (N9.6a), whichever surface saves them.
      updates = { ...updates, agentLessons: parseProjectLessons(updates.agentLessons) }
    }
    if (updates.agentSetup !== undefined) {
      // The one validation for workspace setup, whichever surface saves it.
      updates = { ...updates, agentSetup: parseAgentSetup(updates.agentSetup) }
    }
    if (updates.tryCommand !== undefined) {
      // The one check for Try it's command (N9.4): one line, 500 characters.
      updates = { ...updates, tryCommand: parseTryCommand(updates.tryCommand) }
    }
    if (updates.triageCaptures !== undefined && typeof updates.triageCaptures !== 'boolean') {
      throw new Error('Triage new captures is true or false')
    }
    if (updates.tryItWarningSeen !== undefined && typeof updates.tryItWarningSeen !== 'boolean') {
      throw new Error("Whether Try it's warning was seen is true or false")
    }
    if (updates.agentLimits !== undefined) {
      updates = { ...updates, agentLimits: normalizeAgentLimits(updates.agentLimits) }
    }
    if (updates.githubRepository !== undefined) {
      updates = {
        ...updates,
        githubRepository: normalizeGithubRepositorySetting(updates.githubRepository)
      }
    }
    if (updates.icon !== undefined) {
      updates = { ...updates, icon: normalizeProjectIcon(updates.icon) }
    }
    if (updates.areaId !== undefined) {
      updates = { ...updates, areaId: this.checkAreaId(updates.areaId) }
    }
    if (updates.stage !== undefined) {
      updates = { ...updates, stage: parseProjectStage(updates.stage) }
    }
    if (updates.updateReminder !== undefined) {
      updates = {
        ...updates,
        updateReminder: parseUpdateReminder(
          updates.updateReminder,
          normalizeUpdateReminder(project.updateReminder),
          toIsoDate(new Date())
        )
      }
    }
    Object.assign(project, updates)
    this.save()
    this.projectsChanged(project.id)
    return project
  }

  /** Adds a lesson (N9.6a) to a project, on, and returns it. */
  public addProjectLesson(
    projectId: string,
    input: { text: unknown; source?: ProjectLesson['source'] }
  ): ProjectLesson {
    const project = this.requireProject(projectId)
    const agentLessons = addLesson(projectLessons(project), input, {
      id: uuidv4(),
      now: Date.now()
    })
    this.updateProject(projectId, { agentLessons })
    return agentLessons[agentLessons.length - 1]
  }

  /** Changes a lesson's text or switch and returns it. */
  public updateProjectLesson(
    projectId: string,
    lessonId: string,
    changes: { text?: unknown; enabled?: unknown }
  ): ProjectLesson {
    const project = this.requireProject(projectId)
    const agentLessons = editLesson(projectLessons(project), lessonId, changes)
    this.updateProject(projectId, { agentLessons })
    return agentLessons.find((lesson) => lesson.id === lessonId)!
  }

  /** Deletes a lesson. */
  public removeProjectLesson(projectId: string, lessonId: string): void {
    const project = this.requireProject(projectId)
    this.updateProject(projectId, {
      agentLessons: removeLesson(projectLessons(project), lessonId)
    })
  }

  private requireProject(projectId: string): WatchedProject {
    const project = this.config.projects.find((p) => p.id === projectId)
    if (!project) throw new Error(`Project with ID ${projectId} not found`)
    return project
  }

  /** An area id a project may be put in: a saved area's, or null for "No area". */
  private checkAreaId(areaId: unknown): string | null {
    if (areaId === null || areaId === '') return null
    if (typeof areaId !== 'string' || !this.config.areas.some((area) => area.id === areaId)) {
      throw new Error(`Area with ID ${String(areaId)} not found`)
    }
    return areaId
  }

  /** The areas (N5.1) in their order. */
  public getAreas(): ProjectArea[] {
    return this.config.areas
  }

  /**
   * Saves the whole list of areas, in its order: the one way areas are made,
   * renamed, reordered and removed. A project whose area is no longer in the
   * list moves to "No area"; nothing else about it changes. `assignments`
   * puts projects back in areas in the same save, which is how Undo of a
   * removal restores it in one step.
   */
  public saveAreas(areas: unknown, assignments: Record<string, string | null> = {}): ProjectArea[] {
    if (!Array.isArray(areas)) throw new Error('Areas must be a list')
    const checked: ProjectArea[] = areas.map((entry) => {
      const record = isRecord(entry) ? entry : {}
      const id = typeof record.id === 'string' && record.id.trim() ? record.id : uuidv4()
      return { id, name: normalizeAreaName(record.name) }
    })
    if (new Set(checked.map((area) => area.id)).size !== checked.length) {
      throw new Error('Areas list an area twice')
    }
    const ids = new Set(checked.map((area) => area.id))
    if (!isRecord(assignments)) throw new Error('Area assignments must be an object')
    for (const [projectId, areaId] of Object.entries(assignments)) {
      if (!this.config.projects.some((project) => project.id === projectId)) {
        throw new Error(`Project with ID ${projectId} not found`)
      }
      if (areaId !== null && !ids.has(areaId)) throw new Error(`Area with ID ${areaId} not found`)
    }
    this.config.areas = checked
    for (const project of this.config.projects) {
      if (project.id in assignments) project.areaId = assignments[project.id]
      else if (project.areaId && !ids.has(project.areaId)) project.areaId = null
    }
    this.save()
    this.projectsChanged(this.config.projects[0]?.id ?? '')
    return this.config.areas
  }

  public getProjectAutoDispatchConfig(projectId: string): ProjectAutoDispatchConfig {
    const project = this.config.projects.find((p) => p.id === projectId)
    if (!project) {
      throw new Error(`Project with ID ${projectId} not found`)
    }
    // A project that never chose its own auto-run follows Settings › Agents.
    const { autoRunQueued, maxConcurrentAgents } = this.config.harness
    return {
      projectId: project.id,
      enabled: project.autoDispatch?.enabled ?? autoRunQueued,
      maxConcurrentEmbeddedSessions:
        project.autoDispatch?.maxConcurrentEmbeddedSessions ??
        (autoRunQueued ? maxConcurrentAgents : 0),
      aiOverrideEnabled: project.autoDispatch?.aiOverrideEnabled ?? false,
      defaultProvider: project.autoDispatch?.defaultProvider ?? '',
      defaultModel: project.autoDispatch?.defaultModel ?? '',
      defaultEffort: isAIEffortLevel(project.autoDispatch?.defaultEffort)
        ? project.autoDispatch.defaultEffort
        : '',
      autoArchiveDoneAfterDays: project.autoDispatch?.autoArchiveDoneAfterDays ?? 0,
      agentsPlanFirst: projectAgentsPlanFirst(project),
      reviewBeforeMe: projectReviewBeforeMe(project)
    }
  }

  public updateProjectAutoDispatchConfig(
    projectId: string,
    updates: Partial<ProjectAutoDispatchConfig>
  ): ProjectAutoDispatchConfig {
    const project = this.config.projects.find((p) => p.id === projectId)
    if (!project) {
      throw new Error(`Project with ID ${projectId} not found`)
    }
    const current = this.getProjectAutoDispatchConfig(projectId)
    const next: ProjectAutoDispatchConfig = {
      projectId: project.id,
      enabled: updates.enabled !== undefined ? Boolean(updates.enabled) : current.enabled,
      maxConcurrentEmbeddedSessions:
        updates.maxConcurrentEmbeddedSessions !== undefined
          ? Math.max(0, Math.floor(updates.maxConcurrentEmbeddedSessions))
          : current.maxConcurrentEmbeddedSessions,
      aiOverrideEnabled:
        updates.aiOverrideEnabled !== undefined
          ? Boolean(updates.aiOverrideEnabled)
          : current.aiOverrideEnabled,
      defaultProvider:
        updates.defaultProvider !== undefined
          ? String(updates.defaultProvider).trim()
          : current.defaultProvider,
      defaultModel:
        updates.defaultModel !== undefined
          ? String(updates.defaultModel).trim()
          : current.defaultModel,
      defaultEffort:
        updates.defaultEffort !== undefined
          ? isAIEffortLevel(updates.defaultEffort)
            ? updates.defaultEffort
            : ''
          : current.defaultEffort,
      autoArchiveDoneAfterDays:
        updates.autoArchiveDoneAfterDays !== undefined
          ? Math.min(3650, Math.max(0, Math.floor(Number(updates.autoArchiveDoneAfterDays) || 0)))
          : current.autoArchiveDoneAfterDays,
      agentsPlanFirst:
        updates.agentsPlanFirst !== undefined
          ? updates.agentsPlanFirst === true
          : current.agentsPlanFirst === true,
      reviewBeforeMe:
        updates.reviewBeforeMe !== undefined
          ? updates.reviewBeforeMe === true
          : current.reviewBeforeMe === true
    }
    project.autoDispatch = next
    this.save()
    this.projectsChanged(project.id)
    return next
  }
}
