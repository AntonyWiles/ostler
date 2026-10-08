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
import { Button, Icon, InlineAlert, Radio, RadioGroup, TextField, Tooltip } from '../ui'
import { Bot, Check, Folder, Hexagon, Sparkles } from '../ui/icons'
import { ThemePreview } from './ThemePreview'
import './Welcome.css'

type Step = 'hello' | 'start' | 'extras'
type Start = 'sample' | 'template' | 'blank' | 'import'

const STEPS: { id: Step; label: string }[] = [
  { id: 'hello', label: 'Welcome' },
  { id: 'start', label: 'Your first project' },
  { id: 'extras', label: 'Optional extras' }
]

const THEMES: { value: ThemeSetting; label: string; hint: string }[] = [
  { value: 'system', label: 'System', hint: 'Follows Windows' },
  { value: 'light', label: 'Light', hint: 'Light all the time' },
  { value: 'dark', label: 'Dark', hint: 'Dark all the time' }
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
    const picked = await window.nexusAPI.browseForFolder('Choose the project folder')
    if (!picked.ok) {
      setError(picked.error)
      return
    }
    if (!picked.value) return
    const linked = await window.nexusAPI.linkProjectFolder(project.id, picked.value)
    if (!linked.ok) {
      setError(`Couldn't link the folder. ${linked.error}`)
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
                ? 'Go to the project and skip the rest.'
                : 'Close the welcome without creating anything. Everything here is in Settings too.'
            }
          >
            <Button variant="ghost" disabled={busy} onClick={() => void finish(project)}>
              Skip for now
            </Button>
          </Tooltip>
        </header>

        <WizardSteps steps={STEPS.map((entry) => entry.label)} current={stepIndex} />
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'hello' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">Welcome to {BRAND.name}</h1>
            <p className="nexus-welcome-lead">
              Plan projects with tasks, boards, calendars and timelines. Everything stays on this
              computer. Two quick choices, then your first project.
            </p>
            <TextField
              label="What should we call you?"
              hint="Tasks you assign to yourself show this name. You can change it in Settings › People."
              value={name}
              maxLength={80}
              onChange={(event) => {
                setNameTouched(true)
                setName(event.target.value)
              }}
              data-autofocus
            />
            <fieldset className="nexus-welcome-themes">
              <legend>Theme</legend>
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
                Continue
              </Button>
            </footer>
          </section>
        )}

        {step === 'start' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">How do you want to start?</h1>
            <RadioGroup legend="Your first project">
              <Radio
                name="welcome-start"
                label="Explore the sample project"
                hint={`“${BRAND.sampleProjectName}”: a short tour whose tasks teach you ${BRAND.name} by doing. Remove it when you're done.`}
                checked={start === 'sample'}
                onChange={() => setStart('sample')}
                data-autofocus
              />
              <Radio
                name="welcome-start"
                label="Start from a template"
                hint="A ready-made plan, such as an event, a product launch or a study plan."
                checked={start === 'template'}
                disabled={templates.length === 0}
                onChange={() => setStart('template')}
              />
              <Radio
                name="welcome-start"
                label="A blank project"
                hint="An empty project to fill in yourself."
                checked={start === 'blank'}
                onChange={() => setStart('blank')}
              />
              <Radio
                name="welcome-start"
                label="Import"
                hint="From a spreadsheet (CSV) or a Trello board."
                checked={start === 'import'}
                onChange={() => setStart('import')}
              />
            </RadioGroup>
            {start === 'template' && (
              <TemplatePicker templates={templates} value={templateId} onChange={setTemplateId} />
            )}
            {start === 'blank' && (
              <TextField
                label="Project name"
                value={blankName}
                maxLength={80}
                placeholder="Website relaunch"
                onChange={(event) => setBlankName(event.target.value)}
              />
            )}
            <footer className="nexus-welcome-footer">
              <Button disabled={busy} onClick={() => setStep('hello')}>
                Back
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || !startReady}
                onClick={() => void createProject()}
              >
                {start === 'import' ? 'Choose a file…' : 'Create project'}
              </Button>
            </footer>
          </section>
        )}

        {step === 'extras' && (
          <section className="nexus-welcome-step">
            <h1 id="nexus-welcome-title">A few optional extras</h1>
            <p className="nexus-welcome-lead">
              {project ? `“${project.name}” is ready. ` : ''}Each of these is optional, and you can
              do them later in Settings.
            </p>
            <ul className="nexus-welcome-extras">
              <Extra
                icon={Folder}
                title="Is this a software project?"
                description={
                  folder
                    ? `Linked to ${folder}. ${BRAND.name} reads it and never writes into it.`
                    : `Link its folder to browse files and see Git activity. ${BRAND.name} only reads it.`
                }
                done={folder !== null}
                action={
                  project && folder === null ? (
                    <Button onClick={() => void linkFolder()}>Link a folder…</Button>
                  ) : null
                }
              />
              <Extra
                icon={Sparkles}
                title="Want AI help?"
                description={
                  aiOn
                    ? `${BRAND.aiName} is set up.`
                    : `${BRAND.aiName} can suggest tasks, break goals down and summarise. Use a free model on this PC or an AI account.`
                }
                done={aiOn}
                action={
                  config && !aiOn ? (
                    <Button onClick={() => setSetup('ai')}>Set up AI…</Button>
                  ) : null
                }
              />
              {folder !== null && (
                <Extra
                  icon={Bot}
                  title="Use AI agents?"
                  description={
                    config?.harness.enabled
                      ? 'Agents are on.'
                      : 'Agents work through tasks in your folder, each on its own copy, and nothing changes until you accept it.'
                  }
                  done={config?.harness.enabled ?? false}
                  action={
                    config && !config.harness.enabled ? (
                      <Button onClick={() => setSetup('agents')}>Set up agents…</Button>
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
                {project ? 'Open the project' : 'Finish'}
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
