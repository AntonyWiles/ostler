import { useCallback, useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import type {
  HarnessProjectState,
  HarnessReport,
  ProjectTokenKind,
  RendererProject
} from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { isHarnessPort } from '@shared/harness-url'
import { plural } from '@shared/plural'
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

const HEALTH: Record<HarnessReport['healthStatus'], { label: string; tone: BadgeTone }> = {
  healthy: { label: 'Healthy', tone: 'success' },
  warning: { label: 'Needs attention', tone: 'warning' },
  error: { label: 'Problem', tone: 'danger' }
}

/**
 * Settings › Agents (D10): one switch, a short explanation, and the detailed
 * settings only while the switch is on. Each project's own auto-run options
 * and commit rules live in its Project settings.
 */
export function AgentsSection() {
  const { config, saveConfig } = useSettings()
  const on = config.harness.enabled

  return (
    <>
      <SettingsGroup title="AI agents">
        <Switch
          label="Use AI agents for software projects"
          checked={on}
          onChange={(event) => void saveConfig({ harness: { enabled: event.target.checked } })}
          aria-describedby="nexus-agents-explainer"
        />
        <p id="nexus-agents-explainer" className="nexus-settings-text">
          Agents are AI coding assistants that work through tasks in a project's folder for you.
          Each one works on its own copy of the project, on a separate branch, and nothing reaches
          your folder until you review the changes and accept them. You can stop every agent at once
          with Stop all AI in the status bar.
        </p>
        {!on && (
          <p className="nexus-settings-hint">
            While this is off, {BRAND.name} hides every agent control and doesn't listen for agent
            connections on this computer.
          </p>
        )}
      </SettingsGroup>
      {on && <AgentDetails />}
    </>
  )
}

function AgentDetails() {
  const { config, saveConfig } = useSettings()
  const harness = config.harness
  const automation = config.automationApi

  return (
    <>
      <SettingsGroup
        title="Automation API"
        description={`Lets an assistant you trust plan for you: it can create and change tasks, milestones and Library items through ${BRAND.name}'s automation API, with a token you create for each project.`}
      >
        <Switch
          label="Turn on the automation API"
          checked={automation.enabled}
          onChange={(event) =>
            void saveConfig({ automationApi: { enabled: event.target.checked } })
          }
        />
        <p className="nexus-settings-hint">The ports both APIs use are in Settings › Advanced.</p>
      </SettingsGroup>

      <SettingsGroup title="Monitoring">
        <CommittedNumberField
          label="Check agent state every"
          unit="seconds"
          min={1}
          max={60}
          value={Math.round(harness.pollIntervalMs / 1000)}
          onCommit={(seconds) => void saveConfig({ harness: { pollIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label="Update the health report every"
          unit="seconds"
          min={10}
          max={300}
          value={Math.round(harness.reportIntervalMs / 1000)}
          onCommit={(seconds) => void saveConfig({ harness: { reportIntervalMs: seconds * 1000 } })}
        />
        <CommittedNumberField
          label="Treat an agent as stuck after"
          unit="minutes"
          min={5}
          max={120}
          value={Math.round(harness.staleSessionThresholdMs / 60000)}
          hint="An agent that hasn't reported for this long is flagged in its project's Agents view."
          onCommit={(minutes) =>
            void saveConfig({ harness: { staleSessionThresholdMs: minutes * 60000 } })
          }
        />
        <CommittedNumberField
          label="Keep health reports for"
          unit="days"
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
  const withFolder = projects.filter((project) => projectFolder(project) !== null)
  const [projectId, setProjectId] = useState(withFolder[0]?.id ?? '')
  const project = withFolder.find((candidate) => candidate.id === projectId) ?? withFolder[0]

  if (!project) {
    return (
      <SettingsGroup title="Projects">
        <p className="nexus-settings-text">
          Agents work in a project's folder. Link a folder to a project in its settings to use
          agents there.
        </p>
      </SettingsGroup>
    )
  }

  return (
    <SettingsGroup
      title="Projects"
      description="Connection details, health and recovery for one project's agents."
    >
      <Select
        label="Project"
        value={project.id}
        options={withFolder.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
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

  const load = useCallback(async () => {
    const [stateResult, reportResult] = await Promise.all([
      window.nexusAPI.getHarnessState(id),
      window.nexusAPI.getHarnessReport(id)
    ])
    if (stateResult.ok) setState(stateResult.value)
    if (reportResult.ok) setReport(reportResult.value)
  }, [id])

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
        setError(result.error ?? "That didn't work. Try again.")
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

      <section className="nexus-settings-subsection" aria-labelledby={`agent-api-${id}`}>
        <h4 id={`agent-api-${id}`}>Connect an agent yourself</h4>
        <p className="nexus-settings-hint">
          For an agent you start outside {BRAND.name}: it registers itself with this project's
          shared token. Agents started from {BRAND.name} use their own tokens, so a new shared token
          never disconnects them.
        </p>
        <div className="nexus-settings-inline-actions">
          <TokenControls
            projectId={id}
            kind="harness"
            label="Shared agent token"
            copyDisabled={!isHarnessPort(harnessPort)}
            setError={setError}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              const ok = await confirm({
                title: 'Create a new shared token?',
                body: 'Agents that connected with the current token will need the new one. Agents started from the Agents view are not affected.',
                confirmLabel: 'Create new token',
                tone: 'danger'
              })
              if (!ok) return
              const result = await window.nexusAPI.regenerateHarnessToken(id)
              if (result.ok) replaceProject(result.value)
              else setError(result.error)
            }}
          >
            New token…
          </Button>
        </div>
        <details className="nexus-settings-details">
          <summary>Details</summary>
          <code>
            http://127.0.0.1:{harnessPort}/harness/{id}
          </code>
        </details>
      </section>

      {automationPort !== null && (
        <section className="nexus-settings-subsection" aria-labelledby={`automation-${id}`}>
          <h4 id={`automation-${id}`}>Automation token</h4>
          {project.hasAutomationToken ? (
            <div className="nexus-settings-inline-actions">
              <TokenControls
                projectId={id}
                kind="automation"
                label="Automation token"
                copyDisabled={busy || !isHarnessPort(automationPort)}
                copyTitle="Copies the address, project ID and token the automation API needs"
                setError={setError}
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Create a new automation token?',
                    body: 'The current token stops working at once. Anything using it will need the new one.',
                    confirmLabel: 'Create new token',
                    tone: 'danger'
                  })
                  if (!ok) return
                  const result = await window.nexusAPI.generateAutomationToken(id)
                  if (result.ok) replaceProject(result.value)
                  else setError(result.error)
                }}
              >
                New token…
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Revoke the automation token?',
                    body: 'It stops working at once, and the automation API refuses calls for this project until you create a new one.',
                    confirmLabel: 'Revoke token',
                    tone: 'danger'
                  })
                  if (!ok) return
                  const result = await window.nexusAPI.revokeAutomationToken(id)
                  if (result.ok) replaceProject(result.value)
                  else setError(result.error)
                }}
              >
                Revoke…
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
                  toastUndo('Created an automation token', async () => {
                    const undone = await window.nexusAPI.revokeAutomationToken(id)
                    if (undone.ok) replaceProject(undone.value)
                    else setError(undone.error)
                  })
                }}
              >
                Create automation token
              </Button>
            </div>
          )}
        </section>
      )}

      <section className="nexus-settings-subsection" aria-labelledby={`health-${id}`}>
        <h4 id={`health-${id}`}>
          Health{' '}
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
              {plural(report.metrics.activeSessions, 'agent')} working,{' '}
              {report.metrics.reviewSessions} waiting for review,{' '}
              {plural(report.metrics.pendingTasks, 'run')} queued. Workspaces in use:{' '}
              {report.metrics.usedWorkspaceSlots} of {report.metrics.maximumWorkspaceSlots}. Updated{' '}
              {formatDistanceToNow(new Date(report.generatedAt))} ago.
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
                Refresh
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void run(() => window.nexusAPI.exportHarnessReport(id, 'markdown'))}
              >
                Export as Markdown…
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void run(() => window.nexusAPI.exportHarnessReport(id, 'json'))}
              >
                Export as JSON…
              </Button>
            </div>
          </>
        ) : (
          <p className="nexus-settings-hint">The first report appears within a minute.</p>
        )}
      </section>

      <section className="nexus-settings-subsection" aria-labelledby={`presence-${id}`}>
        <h4 id={`presence-${id}`}>Files agents are using</h4>
        {state && state.filePresence.length > 0 ? (
          <ul className="nexus-settings-list">
            {state.filePresence.map((file) => (
              <li key={file.path} className="nexus-settings-list-row">
                <code>{file.path}</code>
                <Badge>{file.type === 'lock' ? 'Locked' : 'In use'}</Badge>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Release ${file.path}?`,
                      body: 'Only do this if an agent has stopped and left the file marked as in use.',
                      confirmLabel: 'Release file',
                      tone: 'danger'
                    })
                    if (ok) void run(() => window.nexusAPI.forceClearHarnessFile(id, file.path))
                  }}
                >
                  Release…
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="nexus-settings-hint">No agent is using a file right now.</p>
        )}
      </section>

      <section className="nexus-settings-subsection" aria-labelledby={`snapshots-${id}`}>
        <h4 id={`snapshots-${id}`}>Snapshots</h4>
        <p className="nexus-settings-hint">
          A snapshot keeps a copy of one file in {BRAND.name}&apos;s data, so you can recover it if
          an agent changes it badly. Recovering writes a copy to {BRAND.name}&apos;s data, never to
          your folder.
        </p>
        <div className="nexus-settings-inline-actions">
          <TextField
            label="File to snapshot"
            className="nexus-settings-grow"
            placeholder="For example src/app.ts"
            value={snapshotPath}
            onChange={(event) => setSnapshotPath(event.target.value)}
          />
          <Button
            disabled={busy || !snapshotPath.trim()}
            onClick={async () => {
              if (await run(() => window.nexusAPI.createHarnessSnapshot(id, snapshotPath.trim())))
                setSnapshotPath('')
            }}
          >
            Take snapshot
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
                        title: `Saved a recovery copy of ${snapshot.relativePath}`,
                        body: `It's in ${BRAND.name}'s data. Your folder wasn't changed.`,
                        tone: 'success'
                      })
                    }
                  }}
                >
                  Save a recovery copy
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="nexus-settings-hint">No snapshots yet.</p>
        )}
      </section>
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
        aria-label={revealed ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        onClick={async () => {
          if (revealed) return setRevealed(null)
          const result = await window.nexusAPI.revealProjectToken(projectId, kind)
          if (result.ok) setRevealed(result.value)
          else setError(result.error)
        }}
      >
        {revealed ? 'Hide' : 'Show'}
      </Button>
      <Button
        size="sm"
        disabled={copyDisabled}
        title={copyTitle}
        aria-label={`Copy ${label.toLowerCase()} connection details`}
        onClick={async () => {
          const result = await window.nexusAPI.copyProjectConnection(projectId, kind)
          if (!result.ok) return setError(result.error)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </>
  )
}
