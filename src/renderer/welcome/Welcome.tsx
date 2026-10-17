import { useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  ProjectTemplateSummary,
  RendererConfig,
  RendererConfigUpdate,
  RendererProject,
  ThemeSetting
} from '@shared/nexus-api'
import { BLANK_TEMPLATE_ID, SAMPLE_TEMPLATE_ID } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { projectFolder } from '@shared/project-folder'
import { isAiConfigured } from '@shared/ai-configured'
import { useNexus } from '../context/NexusContext'
import { usePeople } from '../context/PeopleContext'
import { ImportFlow } from '../components/import/useImportDialog'
import { TemplatePicker } from '../components/TemplatePicker'
import { WizardSteps } from '../components/WizardSteps'
import { AiSetupDialog } from '../views/settings/AiSetupDialog'
import { AgentSetupDialog } from '../views/settings/AgentSetupDialog'
import { useAppearance } from '../ui/theme/ThemeProvider'
import {
  Button,
  Icon,
  InlineAlert,
  Radio,
  RadioGroup,
  SegmentedControl,
  TextField,
  Tooltip
} from '../ui'
import { Bot, Check, Folder, Hexagon, Sparkles } from '../ui/icons'
import { ThemePreview } from './ThemePreview'
import { INTERFACE_LEVELS } from '@shared/interface-level'
import { useInterfaceLevel } from '../navigation/interface-level'
import { LEVEL_ICONS, levelDescription, levelName } from '../components/InterfaceLevelSwitch'
import './Welcome.css'
import { t } from '@shared/i18n'

type Step = 'hello' | 'start' | 'extras'
type Start = 'sample' | 'template' | 'blank' | 'import'

const STEPS: { id: Step; label: string }[] = [
  {
    id: 'hello',
    get label() {
      return t('onboarding:welcome.welcome2')
    }
  },
  {
    id: 'start',
    get label() {
      return t('onboarding:welcome.firstProject')
    }
  },
  {
    id: 'extras',
    get label() {
      return t('onboarding:welcome.optionalExtras')
    }
  }
]

const THEMES: { value: ThemeSetting; label: string; hint: string }[] = [
  {
    value: 'system',
    get label() {
      return t('onboarding:welcome.system')
    },
    get hint() {
      return t('onboarding:welcome.followsWindows')
    }
  },
  {
    value: 'light',
    get label() {
      return t('onboarding:welcome.light')
    },
    get hint() {
      return t('onboarding:welcome.lightAllTime')
    }
  },
  {
    value: 'dark',
    get label() {
      return t('onboarding:welcome.dark')
    },
    get hint() {
      return t('onboarding:welcome.darkAllTime')
    }
  }
]

/**
 * The first-run welcome (P8.1), shown full-window while
 * `ui.firstRunCompleted` is false. It runs before any project exists, so it
 * uses only app-wide state: the config, people and the project list.
 *
 * 1. Your name (Me's name) and the theme, applied as you choose.
 * 2. How to start: the sample project, a template, a blank project, or an
 *    import. This creates the project.
 * 3. Optional extras, each skippable: link a folder, set up Nexus AI, and
 *    (only with a folder linked) set up agents.
 *
 * "Skip for now" is always there. Before step 2 creates anything it creates
 * nothing; afterwards it finishes. Finishing lands in the new project.
 */
export function Welcome({
  version,
  onDone
}: {
  /** The running version: What's new waits for the next one. */
  version: string
  /** The welcome is over; `projectId` is where to land, or null for Home. */
  onDone: (projectId: string | null) => void
}) {
  const { refreshProjects } = useNexus()
  const people = usePeople()
  const appearance = useAppearance()
  const [step, setStep] = useState<Step>('hello')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [start, setStart] = useState<Start>('sample')
  const [templates, setTemplates] = useState<ProjectTemplateSummary[]>([])
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [blankName, setBlankName] = useState('')
  const [importing, setImporting] = useState(false)
  const [project, setProject] = useState<RendererProject | null>(null)
  const [config, setConfig] = useState<RendererConfig | null>(null)
  const [setup, setSetup] = useState<'ai' | 'agents' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)

  // Each step starts with focus on its first control, so it runs from the keyboard.
  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [step, importing])

  // Me already exists, named after the Windows user; offer that name.
  useEffect(() => {
    if (!nameTouched && people.me) setName(people.me.name)
  }, [people.me, nameTouched])

  useEffect(() => {
    void window.nexusAPI.listProjectTemplates().then((result) => {
      if (!result.ok) return
      const choices = result.value.filter(
        (template) => template.id !== BLANK_TEMPLATE_ID && template.id !== SAMPLE_TEMPLATE_ID
      )
      setTemplates(choices)
      setTemplateId((current) => current ?? choices[0]?.id ?? null)
    })
    void window.nexusAPI.getConfig().then((result) => {
      if (result.ok) setConfig(result.value)
    })
  }, [])

  const finish = async (landOn: RendererProject | null) => {
    setBusy(true)
    const result = await window.nexusAPI.updateConfig({
      ui: { firstRunCompleted: true, lastSeenVersion: version }
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    await refreshProjects()
    onDone(landOn?.id ?? null)
  }

  const saveName = async (): Promise<boolean> => {
    const trimmed = name.trim()
    if (!people.me || !trimmed || trimmed === people.me.name) return true
    const result = await window.nexusAPI.updatePerson(people.me.id, { name: trimmed })
    if (!result.ok) {
      setError(result.error)
      return false
    }
    await people.refresh()
    return true
  }

  const createProject = async () => {
    if (start === 'import') {
      setImporting(true)
      return
    }
    const template =
      start === 'template' ? templates.find((entry) => entry.id === templateId) : undefined
    const projectName =
      start === 'sample'
        ? BRAND.sampleProjectName
        : start === 'template'
          ? (template?.name ?? '')
          : blankName.trim()
    setBusy(true)
    setError(null)
    const result = await window.nexusAPI.createProject({
      name: projectName,
      color: '',
      tags: [],
      notes: '',
      folder: null,
      ...(start === 'sample'
        ? { templateId: SAMPLE_TEMPLATE_ID }
        : start === 'template' && template
          ? { templateId: template.id }
          : {})
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setProject(result.value.project)
    await refreshProjects()
    setStep('extras')
  }

  const linkFolder = async () => {
    if (!project) return
    setError(null)
    const picked = await window.nexusAPI.browseForFolder(
      t('onboarding:welcome.chooseProjectFolder')
    )
    if (!picked.ok) {
      setError(picked.error)
      return
    }
    if (!picked.value) return
    const linked = await window.nexusAPI.linkProjectFolder(project.id, picked.value)
    if (!linked.ok) {
      setError(t('onboarding:welcome.couldntLinkFolder', { error: linked.error }))
      return
    }
    setProject(linked.value)
  }

  const saveConfig = async (updates: RendererConfigUpdate) => {
    const result = await window.nexusAPI.updateConfig(updates)
    if (!result.ok) throw new Error(result.error)
    setConfig(result.value)
  }

  const stepIndex = STEPS.findIndex((entry) => entry.id === step)
  const startReady =
    start === 'blank'
      ? blankName.trim() !== ''
      : start === 'template'
        ? templates.some((entry) => entry.id === templateId)
        : true
  const folder = project ? projectFolder(project) : null
  const aiOn = config ? isAiConfigured(config.ai) : false

  if (importing) {
    return (
      <ImportFlow
        target={{ kind: 'new' }}
        onClose={() => setImporting(false)}
        onImported={(result) => {
          setImporting(false)
          void window.nexusAPI.getProjects().then((projects) => {
            const imported = projects.ok
              ? projects.value.find((entry) => entry.id === result.projectId)
              : undefined
            if (imported) setProject(imported)
            setStep('extras')
          })
        }}
      />
    )
  }

  return (
    <div className="nexus-welcome">
      <main ref={panelRef} className="nexus-welcome-panel" aria-labelledby="nexus-welcome-title">
        <header className="nexus-welcome-header">
          <span className="nexus-welcome-logo">
            <Icon icon={Hexagon} size="lg" />
            {BRAND.name}
          </span>
          <Tooltip
            content={
              project
                ? t('onboarding:welcome.goProjectSkipRest')
                : t('onboarding:welcome.closeWelcomeWithoutCreating')
            }
          >
            <Button variant="ghost" disabled={busy} onClick={() => void finish(project)}>
              {t('onboarding:welcome.skipNow')}
            </Button>
          </Tooltip>
        </header>

        <WizardSteps steps={STEPS.map((entry) => entry.label)} current={stepIndex} />
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'hello' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">{t('onboarding:welcome.welcome')}</h1>
            <p className="nexus-welcome-lead">{t('onboarding:welcome.planProjectsTasksBoards')}</p>
            <TextField
              label={t('onboarding:welcome.whatShouldWeCall')}
              hint={t('onboarding:welcome.tasksAssignYourselfShow')}
              value={name}
              maxLength={80}
              onChange={(event) => {
                setNameTouched(true)
                setName(event.target.value)
              }}
              data-autofocus
            />
            <fieldset className="nexus-welcome-themes">
              <legend>{t('onboarding:welcome.theme')}</legend>
              <div className="nexus-welcome-theme-list">
                {THEMES.map((theme) => (
                  <label
                    key={theme.value}
                    className={`nexus-welcome-theme${appearance.theme === theme.value ? ' is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="welcome-theme"
                      value={theme.value}
                      checked={appearance.theme === theme.value}
                      onChange={() => void appearance.setAppearance({ theme: theme.value })}
                    />
                    <ThemePreview theme={theme.value} />
                    <span className="nexus-welcome-theme-label">{theme.label}</span>
                    <span className="nexus-welcome-theme-hint">{theme.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <footer className="nexus-welcome-footer">
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || name.trim() === ''}
                onClick={async () => {
                  setBusy(true)
                  const saved = await saveName()
                  setBusy(false)
                  if (saved) setStep('start')
                }}
              >
                {t('onboarding:welcome.continue')}
              </Button>
            </footer>
          </section>
        )}

        {step === 'start' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">{t('onboarding:welcome.howDoWantStart')}</h1>
            <RadioGroup legend={t('onboarding:welcome.firstProject')}>
              <Radio
                name="welcome-start"
                label={t('onboarding:welcome.exploreSampleProject')}
                hint={t('onboarding:welcome.shortTourWhoseTasks', {
                  sampleProjectName: BRAND.sampleProjectName
                })}
                checked={start === 'sample'}
                onChange={() => setStart('sample')}
                data-autofocus
              />
              <Radio
                name="welcome-start"
                label={t('onboarding:welcome.startTemplate')}
                hint={t('onboarding:welcome.readyMadePlanSuch')}
                checked={start === 'template'}
                disabled={templates.length === 0}
                onChange={() => setStart('template')}
              />
              <Radio
                name="welcome-start"
                label={t('onboarding:welcome.blankProject')}
                hint={t('onboarding:welcome.emptyProjectFillYourself')}
                checked={start === 'blank'}
                onChange={() => setStart('blank')}
              />
              <Radio
                name="welcome-start"
                label={t('onboarding:welcome.import')}
                hint={t('onboarding:welcome.spreadsheetCsvTrelloBoard')}
                checked={start === 'import'}
                onChange={() => setStart('import')}
              />
            </RadioGroup>
            {start === 'template' && (
              <TemplatePicker templates={templates} value={templateId} onChange={setTemplateId} />
            )}
            {start === 'blank' && (
              <TextField
                label={t('onboarding:welcome.projectName')}
                value={blankName}
                maxLength={80}
                placeholder={t('onboarding:welcome.websiteRelaunch')}
                onChange={(event) => setBlankName(event.target.value)}
              />
            )}
            <footer className="nexus-welcome-footer">
              <Button disabled={busy} onClick={() => setStep('hello')}>
                {t('onboarding:welcome.back')}
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || !startReady}
                onClick={() => void createProject()}
              >
                {start === 'import'
                  ? t('onboarding:welcome.chooseFile')
                  : t('onboarding:welcome.createProject')}
              </Button>
            </footer>
          </section>
        )}

        {step === 'extras' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">{t('onboarding:welcome.fewOptionalExtras')}</h1>
            <p className="nexus-welcome-lead">
              {project
                ? t('onboarding:welcome.readyOptional', { projectName: project.name })
                : t('onboarding:welcome.eachTheseOptionalCan')}
            </p>
            <ul className="nexus-welcome-extras">
              <Extra
                icon={Folder}
                title={t('onboarding:welcome.softwareProject')}
                description={
                  folder
                    ? t('onboarding:welcome.linkedReadsNeverWrites', { folder })
                    : t('onboarding:welcome.linkFolderBrowseFiles')
                }
                done={folder !== null}
                action={
                  project && folder === null ? (
                    <Button onClick={() => void linkFolder()}>
                      {t('onboarding:welcome.linkFolder')}
                    </Button>
                  ) : null
                }
              />
              <Extra
                icon={Sparkles}
                title={t('onboarding:welcome.wantAiHelp')}
                description={
                  aiOn
                    ? t('onboarding:welcome.setUp')
                    : t('onboarding:welcome.canSuggestTasksBreak')
                }
                done={aiOn}
                action={
                  config && !aiOn ? (
                    <Button onClick={() => setSetup('ai')}>
                      {t('onboarding:welcome.setUpAi')}
                    </Button>
                  ) : null
                }
              />
              <LevelExtra />
              {folder !== null && (
                <Extra
                  icon={Bot}
                  title={t('onboarding:welcome.useAiAgents')}
                  description={
                    config?.harness.enabled
                      ? t('onboarding:welcome.agents')
                      : t('onboarding:welcome.agentsWorkThroughTasks')
                  }
                  done={config?.harness.enabled ?? false}
                  action={
                    config && !config.harness.enabled ? (
                      <Button onClick={() => setSetup('agents')}>
                        {t('onboarding:welcome.setUpAgents')}
                      </Button>
                    ) : null
                  }
                />
              )}
            </ul>
            <footer className="nexus-welcome-footer">
              <Button
                variant="primary"
                loading={busy}
                disabled={busy}
                onClick={() => void finish(project)}
                data-autofocus
              >
                {project ? t('onboarding:welcome.openProject') : t('onboarding:welcome.finish')}
              </Button>
            </footer>
          </section>
        )}
      </main>

      {setup === 'ai' && config && (
        <AiSetupDialog
          config={config}
          onClose={() => setSetup(null)}
          saveConfig={saveConfig}
          onKeyCleared={setConfig}
        />
      )}
      {setup === 'agents' && config && (
        <AgentSetupDialog
          config={config}
          onClose={() => setSetup(null)}
          saveConfig={saveConfig}
          onSetUpAi={() => setSetup('ai')}
        />
      )}
    </div>
  )
}

function Extra({
  icon,
  title,
  description,
  done,
  action
}: {
  icon: typeof Folder
  title: string
  description: string
  done: boolean
  action: ReactNode
}) {
  return (
    <li className="nexus-welcome-extra">
      <span className="nexus-welcome-extra-icon">
        <Icon icon={done ? Check : icon} />
      </span>
      <div className="nexus-welcome-extra-text">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action}
    </li>
  )
}

/**
 * How much to show (interface levels), offered once: a new install starts on
 * Essentials, and this is the moment to say so. Settings and the sidebar
 * change it later.
 */
export function LevelExtra() {
  const { level, setLevel } = useInterfaceLevel()
  return (
    <Extra
      icon={LEVEL_ICONS[level]}
      title={t('onboarding:welcome.howMuchToShow')}
      description={levelDescription(level)}
      done={false}
      action={
        <SegmentedControl
          label={t('navigation:interfaceLevel.legend')}
          size="sm"
          value={level}
          onChange={(next) => void setLevel(next)}
          options={INTERFACE_LEVELS.map((choice) => ({
            value: choice,
            label: levelName(choice)
          }))}
        />
      }
    />
  )
}
