import { useCallback, useEffect, useState } from 'react'
import type {
  AIConnectionDraft,
  AIProvider,
  HarnessProjectState,
  HarnessReport,
  ProjectTokenKind,
  RendererConfig,
  RendererProject
} from '@shared/nexus-api'
import { presetForSettings } from '@shared/ai-presets'
import { isHarnessPort } from '@shared/harness-url'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../../../context/NexusContext'
import {
  Badge,
  Button,
  type BadgeTone,
  InlineAlert,
  Select,
  Switch,
  TextField,
  useConfirm,
  useToast
} from '../../../ui'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'
import { AgentSetupDialog } from '../AgentSetupDialog'
import { AiSetupDialog } from '../AiSetupDialog'
import { EffortField } from '../EffortField'
import { AGENT_DEFAULT_MODELS, AGENT_PROVIDER_OPTIONS } from '../agent-model-options'
import { t } from '@shared/i18n'
import { formatRelativeTime } from '@shared/format'

const HEALTH: Record<HarnessReport['healthStatus'], { label: string; tone: BadgeTone }> = {
  healthy: {
    get label() {
      return t('agents:agentsSection.healthy')
    },
    tone: 'success'
  },
  warning: {
    get label() {
      return t('agents:agentsSection.needsAttention')
    },
    tone: 'warning'
  },
  error: {
    get label() {
      return t('agents:agentsSection.problem')
    },
    tone: 'danger'
  }
}

/**
 * Settings › Agents (D10): one switch, a short explanation, and the detailed
 * settings only while the switch is on. Each project's own auto-run options
 * and commit rules live in its Project settings.
 */
export function AgentsSection() {
  const { config, saveConfig } = useSettings()
  const on = config.harness.enabled
  // Turning agents on walks through the guided setup first (P7.2); "Set up
  // AI…" in it swaps to Nexus AI's own setup and back.
  const [setup, setSetup] = useState<'agents' | 'ai' | null>(null)

  return (
    <>
      <SettingsGroup title={t('agents:agentsSection.aiAgents')}>
        <Switch
          label={t('agents:agentsSection.useAiAgentsSoftware')}
          checked={on}
          onChange={(event) => {
            if (event.target.checked) setSetup('agents')
            else void saveConfig({ harness: { enabled: false } })
          }}
          aria-describedby="nexus-agents-explainer"
        />
        <p id="nexus-agents-explainer" className="nexus-settings-text">
          {t('agents:agentsSection.agentsAiCodingAssistants')}
        </p>
        {!on && (
          <p className="nexus-settings-hint">{t('agents:agentsSection.whileOffHidesEvery')}</p>
        )}
      </SettingsGroup>
      {on && <AgentDetails />}
      {setup === 'agents' && (
        <AgentSetupDialog
          config={config}
          saveConfig={saveConfig}
          onClose={() => setSetup(null)}
          onSetUpAi={() => setSetup('ai')}
        />
      )}
      {setup === 'ai' && <AiSetupStep onDone={() => setSetup('agents')} />}
    </>
  )
}

/** Nexus AI's setup, opened from the agent setup's checks. */
function AiSetupStep({ onDone }: { onDone: () => void }) {
  const { config, saveConfig, setConfig } = useSettings()
  return (
    <AiSetupDialog
      config={config}
      onClose={onDone}
      saveConfig={saveConfig}
      onKeyCleared={setConfig}
    />
  )
}

/**
 * The connection the built-in agent's own model runs on: its provider with
 * Nexus AI's key, and Nexus AI's address only for a custom provider, as
 * `resolveOpenCodeTarget` does when it starts a session.
 */
function agentEffortDraft(config: RendererConfig): AIConnectionDraft {
  const provider = (config.harness.agentProvider || config.ai.provider) as AIProvider
  return {
    provider,
    model: config.harness.agentModel,
    ...(provider === 'custom' || provider === config.ai.provider
      ? { baseUrl: config.ai.baseUrl }
      : {})
  }
}

function agentEffortCacheKey(config: RendererConfig): string {
  const draft = agentEffortDraft(config)
  return `${draft.provider} ${draft.baseUrl ?? ''}`
}

/** Which model the built-in agent uses, and how agents run where a project has not chosen. */
function BuiltInAgentGroup() {
  const { config, saveConfig } = useSettings()
  const harness = config.harness
  const ownModel = harness.agentModel !== ''
  const aiModel = config.ai.model
    ? `${presetForSettings(config.ai).label}, ${config.ai.model}`
    : t('agents:agentsSection.isntSetUpYet')
  return (
    <SettingsGroup
      title={t('agents:agentsSection.builtAgent')}
      description={t('agents:agentsSection.agentComesProjectCan')}
    >
      <Select
        label={t('agents:agentsSection.model')}
        value={ownModel ? 'own' : 'same'}
        options={[
          { value: 'same', label: t('agents:agentsSection.same', { aiModel }) },
          { value: 'own', label: t('agents:agentsSection.anotherModel') }
        ]}
        hint={t('agents:agentsSection.agentsNeedModelGood')}
        onChange={(event) =>
          void saveConfig({
            harness:
              event.target.value === 'own'
                ? {
                    agentProvider: config.ai.provider,
                    agentModel:
                      AGENT_DEFAULT_MODELS[config.ai.provider] || config.ai.model || 'gpt-4o'
                  }
                : { agentProvider: '', agentModel: '' }
          })
        }
      />
      {ownModel && (
        <div className="nexus-settings-inline-actions">
          <Select
            label={t('agents:agentsSection.provider')}
            options={AGENT_PROVIDER_OPTIONS}
            value={harness.agentProvider || config.ai.provider}
            onChange={(event) =>
              void saveConfig({
                harness: {
                  agentProvider: event.target.value,
                  agentModel: AGENT_DEFAULT_MODELS[event.target.value] || harness.agentModel
                }
              })
            }
          />
          <CommittedTextField
            label={t('agents:agentsSection.modelId')}
            value={harness.agentModel}
            onCommit={(agentModel) => void saveConfig({ harness: { agentModel } })}
          />
        </div>
      )}
      {ownModel && (
        <EffortField
          model={harness.agentModel}
          cacheKey={agentEffortCacheKey(config)}
          draft={agentEffortDraft(config)}
          effort={harness.agentEffort}
          onChange={(agentEffort) => void saveConfig({ harness: { agentEffort } })}
        />
      )}
      <CommittedNumberField
        label={t('agents:agentsSection.agentsOnce')}
        min={1}
        max={4}
        value={harness.maxConcurrentAgents}
        hint={t('agents:agentsSection.eachProjectEachRun')}
        onCommit={(maxConcurrentAgents) => void saveConfig({ harness: { maxConcurrentAgents } })}
      />
      <Switch
        label={t('agents:agentsSection.runQueuedTasksAutomatically')}
        checked={harness.autoRunQueued}
        onChange={(event) => void saveConfig({ harness: { autoRunQueued: event.target.checked } })}
      />
    </SettingsGroup>
  )
}

/** Text saved when the field loses focus or Enter is pressed; empty is refused. */
function CommittedTextField({
  label,
  value,
  onCommit
}: {
  label: string
  value: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onCommit(next)
    else setDraft(value)
  }
  return (
    <TextField
      label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
      }}
    />
  )
}

function AgentDetails() {
  const { config, saveConfig } = useSettings()
  const harness = config.harness
  const automation = config.automationApi

  return (
    <>
      <BuiltInAgentGroup />
      <SettingsGroup
        title={t('agents:agentsSection.automationApi')}
        description={t('agents:agentsSection.letsAssistantTrustPlan')}
      >
        <Switch
          label={t('agents:agentsSection.turnAutomationApi')}
          checked={automation.enabled}
          onChange={(event) =>
            void saveConfig({ automationApi: { enabled: event.target.checked } })
          }
        />
        <p className="nexus-settings-hint">{t('agents:agentsSection.portsBothApisUse')}</p>
      </SettingsGroup>

      <SettingsGroup title={t('agents:agentsSection.monitoring')}>
        <CommittedNumberField
          label={t('agents:agentsSection.checkAgentStateEvery')}
          unit={t('common:unit.seconds')}
          min={1}
          max={60}
          value={Math.round(harness.pollIntervalMs / 1000)}
          onCommit={(seconds) => void saveConfig({ harness: { pollIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label={t('agents:agentsSection.updateHealthReportEvery')}
          unit={t('common:unit.seconds')}
          min={10}
          max={300}
          value={Math.round(harness.reportIntervalMs / 1000)}
          onCommit={(seconds) => void saveConfig({ harness: { reportIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label={t('agents:agentsSection.treatAgentStuckAfter')}
          unit={t('common:unit.minutes')}
          min={5}
          max={120}
          value={Math.round(harness.staleSessionThresholdMs / 60000)}
          hint={t('agents:agentsSection.agentHasntReportedLong')}
          onCommit={(minutes) =>
            void saveConfig({ harness: { staleSessionThresholdMs: minutes * 60000 } })
          }
        />
        <CommittedNumberField
          label={t('agents:agentsSection.keepHealthReports')}
          unit={t('common:unit.days')}
          min={1}
          max={90}
          value={harness.reportRetentionDays}
          onCommit={(reportRetentionDays) => void saveConfig({ harness: { reportRetentionDays } })}
        />
      </SettingsGroup>

      <ProjectAgentSettings />
    </>
  )
}

/** Tokens, health, file presence and snapshots for one project at a time. */
function ProjectAgentSettings() {
  const { config } = useSettings()
  const { projects } = useNexus()
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0]

  if (!project) return null

  return (
    <SettingsGroup
      title={t('agents:agentsSection.projects')}
      description={t('agents:agentsSection.connectionDetailsHealthRecovery')}
    >
      <Select
        label={t('agents:agentsSection.project')}
        value={project.id}
        options={projects.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
        onChange={(event) => setProjectId(event.target.value)}
      />
      <ProjectAgentTools
        key={project.id}
        project={project}
        harnessPort={config.harness.port}
        automationPort={config.automationApi.enabled ? config.automationApi.port : null}
      />
    </SettingsGroup>
  )
}

function ProjectAgentTools({
  project: initial,
  harnessPort,
  automationPort
}: {
  project: RendererProject
  harnessPort: number
  automationPort: number | null
}) {
  const { refreshProjects } = useNexus()
  const { markSaved } = useSettings()
  const confirm = useConfirm()
  const { toast, toastUndo } = useToast()
  const [project, setProject] = useState(initial)
  const [state, setState] = useState<HarnessProjectState | null>(null)
  const [report, setReport] = useState<HarnessReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [snapshotPath, setSnapshotPath] = useState('')
  const id = project.id
  // Agents work in a folder; the automation token does not need one.
  const hasFolder = projectFolder(project) !== null

  const load = useCallback(async () => {
    if (!hasFolder) return
    const [stateResult, reportResult] = await Promise.all([
      window.nexusAPI.getHarnessState(id),
      window.nexusAPI.getHarnessReport(id)
    ])
    if (stateResult.ok) setState(stateResult.value)
    if (reportResult.ok) setReport(reportResult.value)
  }, [id, hasFolder])

  useEffect(() => {
    void load()
  }, [load])

  /** Runs an action, shows its error, and reloads; true when it worked. */
  const run = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error ?? t('agents:agentsSection.didntWorkTryAgain'))
        return false
      }
      await load()
      return true
    } finally {
      setBusy(false)
    }
  }

  const replaceProject = (updated: RendererProject) => {
    setProject(updated)
    void refreshProjects()
    markSaved()
  }

  return (
    <div className="nexus-settings-subsections">
      {error && (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      )}

      {!hasFolder && (
        <p className="nexus-settings-hint">{t('agents:agentsSection.agentsWorkProjectsFolder')}</p>
      )}

      {hasFolder && (
        <section className="nexus-settings-subsection" aria-labelledby={`agent-api-${id}`}>
          <h4 id={`agent-api-${id}`}>{t('agents:agentsSection.connectAgentYourself')}</h4>
          <p className="nexus-settings-hint">
            {t('agents:agentsSection.agentStartOutsideRegisters')}
          </p>
          <div className="nexus-settings-inline-actions">
            <TokenControls
              projectId={id}
              kind="harness"
              label={t('agents:agentsSection.sharedAgentToken')}
              copyDisabled={!isHarnessPort(harnessPort)}
              setError={setError}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                const ok = await confirm({
                  title: t('agents:agentsSection.createNewSharedToken'),
                  body: t('agents:agentsSection.agentsConnectedCurrentToken'),
                  confirmLabel: t('agents:agentsSection.createNewToken'),
                  tone: 'danger'
                })
                if (!ok) return
                const result = await window.nexusAPI.regenerateHarnessToken(id)
                if (result.ok) replaceProject(result.value)
                else setError(result.error)
              }}
            >
              {t('agents:agentsSection.newToken')}
            </Button>
          </div>
          <details className="nexus-settings-details">
            <summary>{t('agents:agentsSection.details')}</summary>
            <code>
              http://127.0.0.1:{harnessPort}/harness/{id}
            </code>
          </details>
        </section>
      )}

      {automationPort !== null && (
        <section className="nexus-settings-subsection" aria-labelledby={`automation-${id}`}>
          <h4 id={`automation-${id}`}>{t('agents:agentsSection.automationToken')}</h4>
          {project.hasAutomationToken ? (
            <div className="nexus-settings-inline-actions">
              <TokenControls
                projectId={id}
                kind="automation"
                label={t('agents:agentsSection.automationToken')}
                copyDisabled={busy || !isHarnessPort(automationPort)}
                copyTitle={t('agents:agentsSection.copiesAddressProjectId')}
                setError={setError}
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: t('agents:agentsSection.createNewAutomationToken'),
                    body: t('agents:agentsSection.currentTokenStopsWorking'),
                    confirmLabel: t('agents:agentsSection.createNewToken'),
                    tone: 'danger'
                  })
                  if (!ok) return
                  const result = await window.nexusAPI.generateAutomationToken(id)
                  if (result.ok) replaceProject(result.value)
                  else setError(result.error)
                }}
              >
                {t('agents:agentsSection.newToken')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: t('agents:agentsSection.revokeAutomationToken'),
                    body: t('agents:agentsSection.stopsWorkingOnceAutomation'),
                    confirmLabel: t('agents:agentsSection.revokeToken'),
                    tone: 'danger'
                  })
                  if (!ok) return
                  const result = await window.nexusAPI.revokeAutomationToken(id)
                  if (result.ok) replaceProject(result.value)
                  else setError(result.error)
                }}
              >
                {t('agents:agentsSection.revoke')}
              </Button>
            </div>
          ) : (
            <div>
              <Button
                size="sm"
                disabled={busy}
                onClick={async () => {
                  // Creating is undone by revoking, so it needs no question first.
                  const result = await window.nexusAPI.generateAutomationToken(id)
                  if (!result.ok) return setError(result.error)
                  replaceProject(result.value)
                  toastUndo(t('agents:agentsSection.createdAutomationToken'), async () => {
                    const undone = await window.nexusAPI.revokeAutomationToken(id)
                    if (undone.ok) replaceProject(undone.value)
                    else setError(undone.error)
                  })
                }}
              >
                {t('agents:agentsSection.createAutomationToken')}
              </Button>
            </div>
          )}
        </section>
      )}

      {hasFolder && (
        <>
          <section className="nexus-settings-subsection" aria-labelledby={`health-${id}`}>
            <h4 id={`health-${id}`}>
              {t('agents:agentsSection.health')}{' '}
              {report && (
                <Badge tone={HEALTH[report.healthStatus].tone}>
                  {HEALTH[report.healthStatus].label}
                </Badge>
              )}
            </h4>
            {report ? (
              <>
                <p className="nexus-settings-text">{report.summary}</p>
                <p className="nexus-settings-hint">
                  {t('agents:agentsSection.workingWaitingReviewQueued', {
                    reviewSessions: report.metrics.reviewSessions,
                    usedWorkspaceSlots: report.metrics.usedWorkspaceSlots,
                    maximumWorkspaceSlots: report.metrics.maximumWorkspaceSlots,
                    when: formatRelativeTime(new Date(report.generatedAt).getTime()),
                    agentCount: report.metrics.activeSessions,
                    runCount: report.metrics.pendingTasks
                  })}
                </p>
                {report.alerts.length > 0 && (
                  <ul className="nexus-settings-list">
                    {report.alerts.map((alert) => (
                      <li key={alert.code}>
                        <strong>{alert.title}</strong> {alert.detail}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="nexus-settings-inline-actions">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void run(() => window.nexusAPI.getHarnessReport(id))}
                  >
                    {t('agents:agentsSection.refresh')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() => window.nexusAPI.exportHarnessReport(id, 'markdown'))
                    }
                  >
                    {t('agents:agentsSection.exportMarkdown')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void run(() => window.nexusAPI.exportHarnessReport(id, 'json'))}
                  >
                    {t('agents:agentsSection.exportJson')}
                  </Button>
                </div>
              </>
            ) : (
              <p className="nexus-settings-hint">
                {t('agents:agentsSection.firstReportAppearsWithin')}
              </p>
            )}
          </section>

          <section className="nexus-settings-subsection" aria-labelledby={`presence-${id}`}>
            <h4 id={`presence-${id}`}>{t('agents:agentsSection.filesAgentsUsing')}</h4>
            {state && state.filePresence.length > 1 && (
              <div className="nexus-settings-inline-actions">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    const paths = state.filePresence.map((file) => file.path)
                    const ok = await confirm({
                      title: t('agents:agentsSection.releaseAllTitle', { count: paths.length }),
                      body: t('agents:agentsSection.onlyDoIfAgents'),
                      confirmLabel: t('agents:agentsSection.releaseFiles'),
                      tone: 'danger'
                    })
                    if (!ok) return
                    void run(async () => {
                      for (const path of paths) {
                        const result = await window.nexusAPI.forceClearHarnessFile(id, path)
                        if (!result.ok) return result
                      }
                      return { ok: true }
                    })
                  }}
                >
                  {t('agents:agentsSection.releaseAll')}
                </Button>
              </div>
            )}
            {state && state.filePresence.length > 0 ? (
              <ul className="nexus-settings-list">
                {state.filePresence.map((file) => (
                  <li key={file.path} className="nexus-settings-list-row">
                    <code>{file.path}</code>
                    <Badge>
                      {file.type === 'lock'
                        ? t('agents:agentsSection.locked')
                        : t('agents:agentsSection.use')}
                    </Badge>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: t('agents:agentsSection.release2', { path: file.path }),
                          body: t('agents:agentsSection.onlyDoIfAgent'),
                          confirmLabel: t('agents:agentsSection.releaseFile'),
                          tone: 'danger'
                        })
                        if (ok) void run(() => window.nexusAPI.forceClearHarnessFile(id, file.path))
                      }}
                    >
                      {t('agents:agentsSection.release')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="nexus-settings-hint">{t('agents:agentsSection.noAgentUsingFile')}</p>
            )}
          </section>

          <section className="nexus-settings-subsection" aria-labelledby={`snapshots-${id}`}>
            <h4 id={`snapshots-${id}`}>{t('agents:agentsSection.snapshots')}</h4>
            <p className="nexus-settings-hint">{t('agents:agentsSection.snapshotKeepsCopyOne')}</p>
            <div className="nexus-settings-inline-actions">
              <TextField
                label={t('agents:agentsSection.fileSnapshot')}
                className="nexus-settings-grow"
                placeholder={t('agents:agentsSection.exampleSrcAppTs')}
                value={snapshotPath}
                onChange={(event) => setSnapshotPath(event.target.value)}
              />
              <Button
                disabled={busy || !snapshotPath.trim()}
                onClick={async () => {
                  if (
                    await run(() => window.nexusAPI.createHarnessSnapshot(id, snapshotPath.trim()))
                  )
                    setSnapshotPath('')
                }}
              >
                {t('agents:agentsSection.takeSnapshot')}
              </Button>
            </div>
            {state && state.snapshots.length > 0 ? (
              <ul className="nexus-settings-list">
                {state.snapshots.map((snapshot) => (
                  <li key={snapshot.id} className="nexus-settings-list-row">
                    <code>{snapshot.relativePath}</code>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        // Writes only to Nexus data, never the project's folder,
                        // so it runs at once and says what it did.
                        const ok = await run(() =>
                          window.nexusAPI.restoreHarnessSnapshot(id, snapshot.id, true)
                        )
                        if (ok) {
                          toast({
                            title: t('agents:agentsSection.savedRecoveryCopy', {
                              relativePath: snapshot.relativePath
                            }),
                            body: t('agents:agentsSection.sDataFolderWasnt'),
                            tone: 'success'
                          })
                        }
                      }}
                    >
                      {t('agents:agentsSection.saveRecoveryCopy')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="nexus-settings-hint">{t('agents:agentsSection.noSnapshotsYet')}</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/**
 * A project token, hidden by default. The renderer never holds it until the
 * person presses Show; Copy has main build the connection text and copy it.
 */
function TokenControls({
  projectId,
  kind,
  label,
  copyDisabled,
  copyTitle,
  setError
}: {
  projectId: string
  kind: ProjectTokenKind
  label: string
  copyDisabled: boolean
  copyTitle?: string
  setError: (error: string | null) => void
}) {
  const [revealed, setRevealed] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  return (
    <>
      <code className="nexus-settings-token" aria-label={label}>
        {revealed ?? '••••••••••••'}
      </code>
      <Button
        size="sm"
        variant="ghost"
        aria-label={
          revealed
            ? t('agents:agentsSection.hide', { lowerCase: label.toLowerCase() })
            : t('agents:agentsSection.show', { lowerCase: label.toLowerCase() })
        }
        onClick={async () => {
          if (revealed) return setRevealed(null)
          const result = await window.nexusAPI.revealProjectToken(projectId, kind)
          if (result.ok) setRevealed(result.value)
          else setError(result.error)
        }}
      >
        {revealed ? t('agents:agentsSection.hide2') : t('agents:agentsSection.show2')}
      </Button>
      <Button
        size="sm"
        disabled={copyDisabled}
        title={copyTitle}
        aria-label={t('agents:agentsSection.copyConnectionDetails', {
          lowerCase: label.toLowerCase()
        })}
        onClick={async () => {
          const result = await window.nexusAPI.copyProjectConnection(projectId, kind)
          if (!result.ok) return setError(result.error)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? t('agents:agentsSection.copied') : t('agents:agentsSection.copy')}
      </Button>
    </>
  )
}
