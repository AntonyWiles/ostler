import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import {
  DEFAULT_SETTINGS_SECTION,
  hiddenSettingsSections,
  isSettingsSectionId,
  isSettingsSectionShown,
  levelOfEntry,
  settingsSections,
  SETTINGS_SECTIONS,
  type SettingsSectionId
} from '../navigation/registry'
import { settingsPath } from '../navigation/paths'
import { useFeatures, viewContext } from '../navigation/features'
import { useInterfaceLevel } from '../navigation/interface-level'
import { HiddenAtLevelNotice } from '../components/InterfaceLevelSwitch'
import type { RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { Icon, InlineAlert, Spinner } from '../ui'
import { CircleCheck } from '../ui/icons'
import { SettingsProvider, type SettingsApi } from './settings/settings-form'
import { GeneralSection } from './settings/sections/GeneralSection'
import { ProjectsSection } from './settings/sections/ProjectsSection'
import { PeopleSection } from './settings/sections/PeopleSection'
import { NotificationsSection } from './settings/sections/NotificationsSection'
import { AiSection } from './settings/sections/AiSection'
import { AgentsSection } from './settings/sections/AgentsSection'
import { ConnectionsSection } from './settings/sections/ConnectionsSection'
import { DataSection } from './settings/sections/DataSection'
import { AdvancedSection } from './settings/sections/AdvancedSection'
import { AboutSection } from './settings/sections/AboutSection'
import { recordGettingStarted } from '../help/record-getting-started'
import './SettingsView.css'
import { t } from '@shared/i18n'

const SECTION_CONTENT: Record<SettingsSectionId, () => ReactNode> = {
  general: () => <GeneralSection />,
  projects: () => <ProjectsSection />,
  people: () => <PeopleSection />,
  notifications: () => <NotificationsSection />,
  ai: () => <AiSection />,
  agents: () => <AgentsSection />,
  connections: () => <ConnectionsSection />,
  data: () => <DataSection />,
  advanced: () => <AdvancedSection />,
  about: () => <AboutSection />
}

/** How long "Saved" stays in the header after a change. */
const SAVED_MS = 2000

/** Settings at `/settings/:section`, one section at a time. */
export function SettingsView() {
  const { section } = useParams<{ section?: string }>()
  const navigate = useNavigate()
  const features = useFeatures()
  const levels = useInterfaceLevel()
  const ctx = viewContext(features, null, levels)
  const shown = settingsSections(ctx)
  // A section the level hides still opens when asked for by path or search.
  const openable = [...shown, ...hiddenSettingsSections(ctx)]
  const resolved = isSettingsSectionId(section) ? section : null
  const active: SettingsSectionId =
    resolved && openable.some((entry) => entry.id === resolved)
      ? resolved
      : DEFAULT_SETTINGS_SECTION
  // The navigation lists what the level offers, and the open section if it is hidden.
  const sections = SETTINGS_SECTIONS.filter(
    (entry) => shown.some((candidate) => candidate.id === entry.id) || entry.id === active
  )

  // "See where your backups are" on Home's getting-started checklist (P8.1).
  useEffect(() => {
    if (active === 'data') recordGettingStarted('sawBackups')
  }, [active])

  const [config, setConfig] = useState<RendererConfig | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveQueue = useRef(Promise.resolve())

  const load = useCallback(async () => {
    const result = await window.nexusAPI.getConfig()
    if (result.ok) setConfig(result.value)
    else setError(result.error)
  }, [])

  useEffect(() => {
    void load()
    // Another window or main itself may change a setting (the agents switch
    // from the automation API, a project's order): stay current.
    return window.nexusAPI.onProjectStateChange((update) => {
      if (update.field === 'config') void load()
    })
  }, [load])

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current)
    },
    []
  )

  const markSaved = useCallback(() => {
    setError(null)
    setSaved(true)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), SAVED_MS)
  }, [])

  const saveConfig = useCallback(
    (updates: RendererConfigUpdate) => {
      // One at a time, in order, so a fast series of changes lands as made.
      const save = async () => {
        const result = await window.nexusAPI.updateConfig(updates)
        if (result.ok) {
          setConfig(result.value)
          markSaved()
        } else {
          setSaved(false)
          setError(result.error)
        }
      }
      const queued = saveQueue.current.then(save, save)
      saveQueue.current = queued.catch(() => undefined)
      return queued
    },
    [markSaved]
  )

  if (section && resolved && resolved !== section) {
    return <Navigate to={settingsPath(resolved)} replace />
  }

  if (!config) {
    return (
      <div className="nexus-settings-loading">
        <Spinner label={t('settings:settingsView.loadingSettings')} />
      </div>
    )
  }

  const api: SettingsApi = { config, saveConfig, setConfig, markSaved, setError }
  const activeEntry = sections.find((entry) => entry.id === active)

  return (
    <div className="nexus-settings">
      <nav className="nexus-settings-nav" aria-label={t('settings:settingsView.settingsSections')}>
        <h1 className="nexus-settings-nav-title">{t('settings:settingsView.settings')}</h1>
        <ul>
          {sections.map((entry) => (
            <li key={entry.id}>
              <a
                href={`#${settingsPath(entry.id)}`}
                className="nexus-settings-nav-link"
                aria-current={entry.id === active ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault()
                  navigate(settingsPath(entry.id))
                }}
              >
                {entry.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {/* A region, not a second <main>: the shell's content area is the one
          main landmark (P9.2). */}
      <section className="nexus-settings-main" aria-labelledby="nexus-settings-heading">
        <header className="nexus-settings-header">
          <h2 id="nexus-settings-heading" className="nexus-settings-heading">
            {activeEntry?.label}
          </h2>
          <span className="nexus-settings-saved" role="status">
            {saved && (
              <>
                <Icon icon={CircleCheck} /> {t('settings:settingsView.saved')}
              </>
            )}
          </span>
        </header>
        {error && (
          <InlineAlert
            tone="danger"
            title={t('settings:settingsView.changeWasntSaved')}
            onDismiss={() => setError(null)}
          >
            {error}
          </InlineAlert>
        )}
        {activeEntry && !isSettingsSectionShown(active, ctx) && (
          <HiddenAtLevelNotice name={activeEntry.label} level={levelOfEntry(activeEntry)} />
        )}
        <SettingsProvider value={api}>
          <div className="nexus-settings-body">{SECTION_CONTENT[active]()}</div>
        </SettingsProvider>
      </section>
    </div>
  )
}
