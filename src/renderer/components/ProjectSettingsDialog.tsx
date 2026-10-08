import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  MAX_PROJECT_CONVENTIONS_LENGTH,
  normalizeHarnessCommitRules,
  type EstimateUnit,
  type ProjectAiSettings,
  type ProjectAutoDispatchConfig,
  type RendererProject
} from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { projectFolder } from '@shared/project-folder'
import { useFeatures } from '../navigation/features'
import {
  Button,
  Dialog,
  Icon,
  InlineAlert,
  NumberField,
  Section,
  SegmentedControl,
  Select,
  Switch,
  TextArea,
  TextField,
  useToast
} from '../ui'
import { CircleCheck } from '../ui/icons'
import { ProjectColorPicker } from './ProjectColorPicker'
import { ProjectLabelsManager } from './ProjectLabelsManager'
import { renameProject } from './ProjectActions'
import {
  AGENT_DEFAULT_MODELS as DEFAULT_MODELS,
  AGENT_PROVIDER_OPTIONS as PROVIDER_OPTIONS
} from '../views/settings/agent-model-options'
import './ProjectSettingsDialog.css'

const CONVENTIONS_EXAMPLE = '- Run npm test before committing\n- Use tabs, not spaces'

const COMMIT_RULES_EXAMPLE = `[{"id":"no-env","kind":"forbid-path","pathPattern":"*.env","errorMessage":"Do not commit environment files."}]`

interface ProjectSettingsDialogProps {
  project: RendererProject
  onClose: () => void
  /** Called after every saved change, so lists showing the project refresh. */
  onChanged: () => void
}

/**
 * One project's settings (information-architecture.md, "Per-project
 * settings"): name and colour, the folder, the board's tidy-up, and, while
 * agents are on, how agents run here. Changes save as they are made.
 */
export function ProjectSettingsDialog({ project, onClose, onChanged }: ProjectSettingsDialogProps) {
  const features = useFeatures()
  const { toastUndo } = useToast()
  const [current, setCurrent] = useState(project)
  const [name, setName] = useState(project.name)
  const [nameError, setNameError] = useState<string | null>(null)
  const [colors, setColors] = useState<string[]>([])
  const [autoRun, setAutoRun] = useState<ProjectAutoDispatchConfig | null>(null)
  const [aiSettings, setAiSettings] = useState<ProjectAiSettings | null>(null)
  // AI is set up. Inside a project kept out of AI, features.ai is off there,
  // and this is where it is turned back on.
  const aiSetUp = features.ai || features.aiKeptOut === true
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const folder = projectFolder(current)

  useEffect(() => {
    void window.nexusAPI.getNewProjectDefaults().then((result) => {
      if (result.ok) setColors(result.value.colors)
    })
    void window.nexusAPI.getProjectAutoDispatchConfig(project.id).then((result) => {
      if (result.ok) setAutoRun(result.value)
    })
    void window.nexusAPI.getProjectAISettings(project.id).then((result) => {
      if (result.ok) setAiSettings(result.value)
    })
  }, [project.id])

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 2000)
    return () => clearTimeout(timer)
  }, [saved])

  const done = (updated?: RendererProject) => {
    if (updated) setCurrent(updated)
    setError(null)
    setSaved(true)
    onChanged()
  }

  const saveName = async () => {
    const problem = await renameProject(current, name)
    if (problem) {
      setNameError(problem)
      return
    }
    if (name.trim() !== current.name) done({ ...current, name: name.trim() })
  }

  const saveColour = async (color: string) => {
    const result = await window.nexusAPI.updateProject(current.id, { color })
    if (result.ok) done(result.value)
    else setError(result.error)
  }

  const linkFolder = async () => {
    const picked = await window.nexusAPI.browseForFolder(`Choose a folder for ${current.name}`)
    if (!picked.ok) return setError(picked.error)
    if (!picked.value) return
    const linked = await window.nexusAPI.linkProjectFolder(current.id, picked.value)
    if (linked.ok) done(linked.value)
    else setError(linked.error)
  }

  // Unlinking is undone by linking the same folder again, so it happens at
  // once and offers undo.
  const unlinkFolder = async () => {
    const was = folder
    const unlinked = await window.nexusAPI.unlinkProjectFolder(current.id)
    if (!unlinked.ok) return setError(unlinked.error)
    done(unlinked.value)
    if (was) {
      toastUndo(`Unlinked the folder from ${current.name}`, async () => {
        const relinked = await window.nexusAPI.linkProjectFolder(current.id, was)
        if (relinked.ok) done(relinked.value)
        else setError(relinked.error)
      })
    }
  }

  const saveEstimateUnit = async (estimateUnit: EstimateUnit) => {
    const result = await window.nexusAPI.updateProject(current.id, { estimateUnit })
    if (result.ok) done(result.value)
    else setError(result.error)
  }
  const labelsSaved = useCallback(() => {
    setError(null)
    setSaved(true)
  }, [])

  const saveAiSettings = async (updates: {
    access?: boolean
    profileSetting?: ProjectAiSettings['profileSetting']
  }) => {
    const result = await window.nexusAPI.updateProjectAISettings(current.id, updates)
    if (!result.ok) return setError(result.error)
    setAiSettings(result.value)
    done({
      ...current,
      aiAccess: result.value.access,
      aiProfile: result.value.profileSetting
    })
  }

  const saveAutoRun = async (updates: Partial<ProjectAutoDispatchConfig>) => {
    const result = await window.nexusAPI.updateProjectAutoDispatchConfig(current.id, updates)
    if (result.ok) {
      setAutoRun(result.value)
      done()
    } else setError(result.error)
  }

  return (
    <Dialog
      open
      size="lg"
      title={`${current.name} settings`}
      onClose={onClose}
      footer={
        <>
          <span className="nexus-project-settings-saved" role="status">
            {saved && (
              <>
                <Icon icon={CircleCheck} /> Saved
              </>
            )}
          </span>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="nexus-project-settings">
        {error && (
          <InlineAlert
            tone="danger"
            title="That change wasn't saved"
            onDismiss={() => setError(null)}
          >
            {error}
          </InlineAlert>
        )}

        <Group title="Name and colour">
          <TextField
            label="Project name"
            value={name}
            maxLength={80}
            error={nameError ?? undefined}
            onChange={(event) => {
              setName(event.target.value)
              setNameError(null)
            }}
            onBlur={() => void saveName()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveName()
            }}
          />
          {colors.length > 0 && (
            <ProjectColorPicker
              colors={colors}
              value={current.color}
              onChange={(color) => void saveColour(color)}
              name={`project-settings-colour-${current.id}`}
            />
          )}
        </Group>

        <Group
          title="Folder"
          description="A folder is optional. Link one when the project has files on this computer, such as code or documents."
        >
          {folder ? (
            <div className="nexus-project-settings-folder">
              <span className="nexus-project-settings-path" title={folder}>
                {folder}
              </span>
              <Button onClick={() => void unlinkFolder()}>Unlink folder</Button>
            </div>
          ) : (
            <div className="nexus-project-settings-folder">
              <span className="nexus-project-settings-muted">No folder linked.</span>
              <Button onClick={() => void linkFolder()}>Link a folder…</Button>
            </div>
          )}
        </Group>

        <Group title="Estimates" description="How this project's task estimates count.">
          <SegmentedControl
            label="Estimate in"
            value={current.estimateUnit ?? 'points'}
            onChange={(unit) => void saveEstimateUnit(unit)}
            options={[
              { value: 'points', label: 'Points' },
              { value: 'hours', label: 'Hours' }
            ]}
          />
        </Group>

        {aiSetUp && aiSettings && (
          <Group title={BRAND.aiName}>
            <Switch
              label={`${BRAND.aiName} can read this project`}
              hint={`When off, ${BRAND.aiName} never reads or sends anything from this project, and its AI buttons are hidden.`}
              checked={aiSettings.access}
              onChange={(event) => void saveAiSettings({ access: event.target.checked })}
            />
            <SegmentedControl
              label="Kind of project"
              value={aiSettings.profileSetting}
              onChange={(profileSetting) => void saveAiSettings({ profileSetting })}
              options={(
                [
                  {
                    value: 'auto',
                    label: `Auto (${aiSettings.profile === 'software' ? 'software' : 'general'})`
                  },
                  { value: 'software', label: 'Software' },
                  { value: 'general', label: 'General' }
                ] as const
              ).map((option) => ({ ...option, disabled: !aiSettings.access }))}
            />
            <p className="nexus-project-settings-muted">
              Auto is software when the linked folder is a Git repository. For software projects AI
              writes tasks for coding agents; for general ones, for the person doing them.
            </p>
          </Group>
        )}

        <Group
          title="Labels"
          description="The labels on this project's tasks. A colour tells them apart on the Board."
        >
          <ProjectLabelsManager projectId={current.id} onError={setError} onSaved={labelsSaved} />
        </Group>

        {autoRun && (
          <Group title="Board">
            <NumberField
              label="Archive done tasks after"
              unit="days"
              min={0}
              max={3650}
              value={autoRun.autoArchiveDoneAfterDays ?? 0}
              hint="Done tasks move to the archive this many days after they're finished. 0 turns it off."
              onChange={(days) => {
                if (days !== null) void saveAutoRun({ autoArchiveDoneAfterDays: Math.floor(days) })
              }}
            />
          </Group>
        )}

        {features.agents && autoRun && (
          <AgentGroup
            project={current}
            hasFolder={folder !== null}
            autoRun={autoRun}
            saveAutoRun={(updates) => void saveAutoRun(updates)}
            onSaved={done}
            setError={setError}
          />
        )}
      </div>
    </Dialog>
  )
}

function Group({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <Section title={title} description={description} headingLevel={3}>
      <div className="nexus-project-settings-rows">{children}</div>
    </Section>
  )
}

/** Shown only while agents are on (D10). */
function AgentGroup({
  project,
  hasFolder,
  autoRun,
  saveAutoRun,
  onSaved,
  setError
}: {
  project: RendererProject
  hasFolder: boolean
  autoRun: ProjectAutoDispatchConfig
  saveAutoRun: (updates: Partial<ProjectAutoDispatchConfig>) => void
  onSaved: (project: RendererProject) => void
  setError: (error: string | null) => void
}) {
  const rulesText = (value: RendererProject) =>
    JSON.stringify(value.harnessCommitRules ?? [], null, 2)
  const [rules, setRules] = useState(rulesText(project))
  const [rulesError, setRulesError] = useState<string | null>(null)

  if (!hasFolder) {
    return (
      <Group title="Agents">
        <p className="nexus-project-settings-muted">
          Link a folder to let agents work on this project.
        </p>
      </Group>
    )
  }

  const saveRules = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(rules)
    } catch {
      setRulesError('Commit rules must be valid JSON, like the example below.')
      return
    }
    const next = normalizeHarnessCommitRules(parsed)
    if (JSON.stringify(next) === JSON.stringify(project.harnessCommitRules ?? [])) return
    const result = await window.nexusAPI.updateProject(project.id, { harnessCommitRules: next })
    if (!result.ok) return setError(result.error)
    setRules(rulesText(result.value))
    setRulesError(null)
    onSaved(result.value)
  }

  const off = !autoRun.enabled
  return (
    <>
      <Group
        title="Agents"
        description="How agents pick up this project's tasks. Every run works on its own copy, and nothing reaches your folder until you accept it."
      >
        <Switch
          label="Run queued tasks automatically"
          hint="Starts built-in agents on queued tasks by themselves, up to the limit below."
          checked={autoRun.enabled}
          onChange={(event) => {
            const enabled = event.target.checked
            saveAutoRun({
              enabled,
              maxConcurrentEmbeddedSessions: enabled
                ? Math.max(1, autoRun.maxConcurrentEmbeddedSessions || 1)
                : 0
            })
          }}
        />
        <NumberField
          label="Agents at once"
          min={1}
          max={4}
          disabled={off}
          value={Math.max(1, autoRun.maxConcurrentEmbeddedSessions || 1)}
          hint="Up to 4: each run needs its own workspace."
          onChange={(value) => {
            if (value !== null && value >= 1 && value <= 4) {
              saveAutoRun({ maxConcurrentEmbeddedSessions: Math.floor(value) })
            }
          }}
        />
        <Switch
          label="Queue Ready tasks automatically"
          hint="Ready tasks join the queue by themselves, even while the tasks they depend on are open. They start once those are done."
          checked={autoRun.autoQueueReadyWork}
          disabled={off}
          onChange={(event) => saveAutoRun({ autoQueueReadyWork: event.target.checked })}
        />
        <Switch
          label="Close runs that needed no changes"
          hint="A finished run that changed nothing, and whose agent reported it was done, closes without asking. Runs with changes always wait for you."
          checked={autoRun.autoAcceptNoChangeSessions}
          disabled={off}
          onChange={(event) => saveAutoRun({ autoAcceptNoChangeSessions: event.target.checked })}
        />
        <Switch
          label="Use a different AI model for this project"
          hint="Agents normally use the model chosen in Settings › Agents. Keys and addresses still come from Settings › AI."
          checked={autoRun.aiOverrideEnabled}
          onChange={(event) => saveAutoRun({ aiOverrideEnabled: event.target.checked })}
        />
        {autoRun.aiOverrideEnabled && (
          <div className="nexus-project-settings-pair">
            <Select
              label="Provider"
              options={PROVIDER_OPTIONS}
              value={autoRun.defaultProvider || 'openai'}
              onChange={(event) => {
                const provider = event.target.value
                saveAutoRun({
                  defaultProvider: provider,
                  ...(DEFAULT_MODELS[provider] ? { defaultModel: DEFAULT_MODELS[provider] } : {})
                })
              }}
            />
            <ModelField
              value={autoRun.defaultModel}
              onCommit={(defaultModel) => saveAutoRun({ defaultModel })}
            />
          </div>
        )}
      </Group>

      <ConventionsGroup project={project} onSaved={onSaved} setError={setError} />

      <Group
        title="Commit rules"
        description="Checked on every commit an agent makes. A rejected commit tells the agent which rule failed and what to fix."
      >
        <TextArea
          label="Rules (JSON)"
          className="nexus-project-settings-code"
          value={rules}
          rows={6}
          spellCheck={false}
          error={rulesError ?? undefined}
          hint={
            <>
              Kinds: forbid-path, require-path, forbid-content, require-content. Paths are globs and
              content is a regular expression. Example: <code>{COMMIT_RULES_EXAMPLE}</code>
            </>
          }
          onChange={(event) => {
            setRules(event.target.value)
            setRulesError(null)
          }}
          onBlur={() => void saveRules()}
        />
      </Group>
    </>
  )
}

function ModelField({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onCommit(next)
  }
  return (
    <TextField
      label="Model"
      value={draft}
      placeholder="For example gpt-4o"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
      }}
    />
  )
}

/**
 * Project conventions (D25): written once here, given to every coding agent
 * on this project, built-in or connected, as project context.
 */
function ConventionsGroup({
  project,
  onSaved,
  setError
}: {
  project: RendererProject
  onSaved: (project: RendererProject) => void
  setError: (error: string | null) => void
}) {
  const saved = project.agentConventions ?? ''
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const tooLong = draft.length > MAX_PROJECT_CONVENTIONS_LENGTH

  const save = async () => {
    if (draft === saved || tooLong) return
    const result = await window.nexusAPI.updateProject(project.id, { agentConventions: draft })
    if (!result.ok) return setError(result.error)
    onSaved(result.value)
  }

  return (
    <Group
      title="Conventions"
      description="How work is done in this project: code style, commands to run, things to avoid. Every agent gets these with each task, so you never paste them into a task again."
    >
      <TextArea
        label="Conventions (Markdown)"
        className="nexus-project-settings-code"
        value={draft}
        rows={6}
        placeholder={CONVENTIONS_EXAMPLE}
        error={
          tooLong
            ? `Keep conventions under ${MAX_PROJECT_CONVENTIONS_LENGTH.toLocaleString()} characters.`
            : undefined
        }
        hint="Saved when you leave the field. Agents read them; they don't give agents any more access."
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save()}
      />
    </Group>
  )
}
