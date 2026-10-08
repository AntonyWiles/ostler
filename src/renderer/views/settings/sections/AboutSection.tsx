import { useEffect, useState } from 'react'
import { BRAND } from '@shared/brand'
import type { UpdateState } from '@shared/nexus-api'
import { CopyDiagnosticsButton } from '../../../components/CopyDiagnosticsButton'
import { useUpdateState } from '../../../hooks/useUpdateState'
import { Button, Dialog, ErrorText, ProgressBar, Switch, useConfirm } from '../../../ui'
import { absoluteTimeText } from '../../../ui/date-text'
import { plural } from '@shared/plural'
import { SettingsGroup, useSettings } from '../settings-form'

/** One plain sentence for where updating stands. */
export function updateStatusText(state: UpdateState | null): string {
  if (!state) return 'Looking…'
  switch (state.status) {
    case 'off':
      return state.reason === 'portable'
        ? `This is the portable ${BRAND.name}, which does not update itself. Download the new version when you want it.`
        : 'Updates are off in development builds.'
    case 'idle':
      return 'Not checked yet.'
    case 'checking':
      return 'Checking for updates…'
    case 'up-to-date':
      return `${BRAND.name} is up to date. Checked ${absoluteTimeText(state.checkedAt)}.`
    case 'available':
      return `Version ${state.version} is available.`
    case 'downloading':
      return `Downloading version ${state.version}…`
    case 'ready':
      if (state.restartWhenAgentsFinish) {
        return `Version ${state.version} installs when the agents finish (${plural(state.agentsRunning, 'agent')} working).`
      }
      return state.agentsRunning > 0
        ? `Version ${state.version} is ready. ${plural(state.agentsRunning, 'agent')} working: restarting now stops them.`
        : `Version ${state.version} is ready. Restart to update.`
    case 'error':
      return state.message
  }
}

/** Settings › About › Updates (P10.1). */
function UpdatesGroup() {
  const { config, saveConfig } = useSettings()
  const { state, error, run } = useUpdateState()
  const confirm = useConfirm()
  const updates = config.updates
  const off = state?.status === 'off'

  const restartNow = async () => {
    if (state?.status === 'ready' && state.agentsRunning > 0) {
      const ok = await confirm({
        title: 'Restart now?',
        body: `${plural(state.agentsRunning, 'agent')} working will stop. Their work so far is kept on their branches.`,
        confirmLabel: 'Restart now',
        tone: 'danger'
      })
      if (!ok) return
    }
    await run(window.nexusAPI.restartToUpdate('now'))
  }

  return (
    <SettingsGroup title="Updates">
      <p className="nexus-settings-text" role="status">
        {updateStatusText(state)}
      </p>
      {state?.status === 'downloading' && (
        <ProgressBar label="Download" value={state.percent} showLabel />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {!off && (
        <div className="nexus-settings-inline-actions">
          {state?.status === 'ready' ? (
            <>
              {state.agentsRunning > 0 && !state.restartWhenAgentsFinish && (
                <Button
                  onClick={() => void run(window.nexusAPI.restartToUpdate('when-agents-finish'))}
                >
                  Restart when agents finish
                </Button>
              )}
              <Button
                variant={state.agentsRunning > 0 ? 'secondary' : 'primary'}
                onClick={() => void restartNow()}
              >
                Restart now
              </Button>
            </>
          ) : state?.status === 'available' ? (
            <Button onClick={() => void run(window.nexusAPI.downloadUpdate())}>
              Download version {state.version}
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={state?.status === 'checking' || state?.status === 'downloading'}
              onClick={() => void run(window.nexusAPI.checkForUpdates())}
            >
              Check for updates
            </Button>
          )}
        </div>
      )}
      {state && 'notes' in state && state.notes && (
        <details className="nexus-settings-details">
          <summary>What&apos;s new in {state.version}</summary>
          <p className="nexus-settings-text nexus-settings-notes">{state.notes}</p>
        </details>
      )}
      {!off && (
        <>
          <Switch
            label="Check for updates automatically"
            hint={`${BRAND.name} looks for a new version each time it starts.`}
            checked={updates.checkAutomatically}
            onChange={(event) =>
              void saveConfig({ updates: { checkAutomatically: event.target.checked } })
            }
          />
          <Switch
            label="Download updates automatically"
            hint={`A new version downloads in the background. ${BRAND.name} never restarts without asking.`}
            checked={updates.downloadAutomatically}
            onChange={(event) =>
              void saveConfig({ updates: { downloadAutomatically: event.target.checked } })
            }
          />
          <Switch
            label="Receive beta updates"
            hint="Try new versions before everyone else. They may have more problems."
            checked={updates.receiveBeta}
            onChange={(event) =>
              void saveConfig({ updates: { receiveBeta: event.target.checked } })
            }
          />
        </>
      )}
    </SettingsGroup>
  )
}

/** Settings › About › Open source licences (P10.2): the notices the installer ships. */
function LicencesGroup() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const show = async () => {
    setOpen(true)
    if (text !== null) return
    const result = await window.nexusAPI.getThirdPartyNotices()
    if (result.ok) {
      setText(result.value)
      setError(null)
    } else setError(`The licences could not be read: ${result.error}`)
  }

  return (
    <SettingsGroup
      title="Open source licences"
      description={`${BRAND.name} is built with open source packages. Each is listed with its licence.`}
    >
      <div>
        <Button variant="secondary" onClick={() => void show()}>
          Open source licences
        </Button>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Open source licences" size="lg">
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <pre className="nexus-settings-licences" tabIndex={0} aria-label="Licence texts">
            {text ?? 'Loading…'}
          </pre>
        )}
      </Dialog>
    </SettingsGroup>
  )
}

/** Settings › About: version, updates (P10.1), what the app promises, and Copy diagnostics (P1.2). */
export function AboutSection() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    void window.nexusAPI.getAppVersion().then((result) => {
      if (result.ok) setVersion(result.value)
    })
  }, [])

  return (
    <>
      <SettingsGroup title={BRAND.fullName}>
        <dl className="nexus-settings-stats">
          <div className="nexus-settings-stat">
            <dt>Version</dt>
            <dd className="tabular-nums">{version || '…'}</dd>
          </div>
        </dl>
        <p className="nexus-settings-text">
          A project manager that keeps your data on this computer: no account, no cloud and no
          tracking. {BRAND.name} only reads your project folders. It changes one only when you
          accept an agent&apos;s changes or ask it to create a new project folder.
        </p>
      </SettingsGroup>

      <UpdatesGroup />

      <LicencesGroup />

      <SettingsGroup
        title="Diagnostics"
        description="Copies versions, counts and the end of the log for a bug report. Your name, keys and tokens are removed, and project names are never included. Nothing is sent anywhere."
      >
        <div>
          <CopyDiagnosticsButton />
        </div>
      </SettingsGroup>
    </>
  )
}
