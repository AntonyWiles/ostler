import { useCallback, useEffect, useState } from 'react'
import type { AgentRequirements, RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { presetForSettings } from '@shared/ai-presets'
import { BRAND } from '@shared/brand'
import {
  Badge,
  Button,
  Dialog,
  InlineAlert,
  NumberField,
  Radio,
  RadioGroup,
  Select,
  Spinner,
  Switch,
  TextField
} from '../../ui'
import { AGENT_DEFAULT_MODELS, AGENT_PROVIDER_OPTIONS } from './agent-model-options'
import './AgentSetupDialog.css'

type Step = 1 | 2 | 3 | 4

const STEP_TITLES: Record<Step, string> = {
  1: 'What agents do',
  2: 'Check what agents need',
  3: 'Choose a model',
  4: 'Choose how agents run'
}

interface AgentSetupDialogProps {
  config: RendererConfig
  onClose: () => void
  /** Saves the choices and turns agents on, in one change. */
  saveConfig: (updates: RendererConfigUpdate) => Promise<void>
  /** Opens Nexus AI's own setup; the dialog checks again when it is shown next. */
  onSetUpAi: () => void
}

/**
 * The guided start for "Use AI agents" (P7.2): what agents do and how Nexus
 * keeps them safe, what they need, which model the built-in agent uses, and
 * how many run at once. Agents go on only at "Turn on agents"; closing the
 * dialog leaves them off.
 */
export function AgentSetupDialog({
  config,
  onClose,
  saveConfig,
  onSetUpAi
}: AgentSetupDialogProps) {
  const harness = config.harness
  const [step, setStep] = useState<Step>(1)
  const [checks, setChecks] = useState<AgentRequirements | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [ownModel, setOwnModel] = useState(Boolean(harness.agentModel))
  const [provider, setProvider] = useState(harness.agentProvider || config.ai.provider)
  const [model, setModel] = useState(harness.agentModel)
  const [concurrency, setConcurrency] = useState<number | null>(harness.maxConcurrentAgents || 1)
  const [autoRun, setAutoRun] = useState(harness.autoRunQueued)
  const [saving, setSaving] = useState(false)

  const check = useCallback(async () => {
    setChecking(true)
    setCheckError(null)
    const result = await window.nexusAPI.checkAgentRequirements()
    setChecking(false)
    if (result.ok) setChecks(result.value)
    else setCheckError(result.error)
  }, [])

  useEffect(() => {
    if (step === 2) void check()
  }, [step, check])

  const aiPreset = presetForSettings(config.ai)
  const sameAsAi = config.ai.model ? `${aiPreset.label}, ${config.ai.model}` : 'not set up yet'
  const modelReady = !ownModel || model.trim() !== ''
  const concurrencyReady = concurrency !== null && concurrency >= 1 && concurrency <= 4
  const failing = checks
    ? [checks.gitVersion === null, !checks.aiConfigured, !checks.runtimePresent].filter(Boolean)
        .length
    : 0

  const finish = async () => {
    if (!concurrencyReady || !modelReady) return
    setSaving(true)
    await saveConfig({
      harness: {
        enabled: true,
        agentProvider: ownModel ? provider : '',
        agentModel: ownModel ? model.trim() : '',
        maxConcurrentAgents: concurrency,
        autoRunQueued: autoRun
      }
    })
    setSaving(false)
    onClose()
  }

  const canGoOn = step === 3 ? modelReady : step === 4 ? concurrencyReady : !checking

  return (
    <Dialog
      open
      size="md"
      title="Turn on AI agents"
      description={`Step ${step} of 4: ${STEP_TITLES[step]}`}
      onClose={onClose}
      canDismiss={!saving}
      closeOnBackdrop={false}
      footer={
        <>
          {step > 1 && (
            <Button onClick={() => setStep((step - 1) as Step)} disabled={saving}>
              Back
            </Button>
          )}
          {step < 4 ? (
            <Button
              variant="primary"
              disabled={!canGoOn}
              onClick={() => setStep((step + 1) as Step)}
            >
              Next
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!canGoOn}
              loading={saving}
              onClick={() => void finish()}
            >
              Turn on agents
            </Button>
          )}
        </>
      }
    >
      <div className="nexus-agent-setup">
        {step === 1 && (
          <>
            <p className="nexus-agent-setup__text">
              Agents are AI coding assistants that work through a software project&apos;s tasks for
              you. You queue a task, an agent writes and commits the code, and you review what it
              did. They work only on tasks you give them.
            </p>
            <ul className="nexus-agent-setup__list">
              <li>Each agent works on its own copy of the project, on a separate branch.</li>
              <li>
                Nothing reaches your folder until you review the changes and press Accept changes.
              </li>
              <li>Stop all AI in the status bar stops every agent at once.</li>
            </ul>
          </>
        )}

        {step === 2 && (
          <>
            {checking && !checks && <Spinner label="Checking" />}
            {checkError && (
              <InlineAlert tone="danger" title="Couldn't check">
                {checkError}
              </InlineAlert>
            )}
            {checks && (
              <ul className="nexus-agent-setup__checks" aria-label="Requirements">
                <Requirement
                  label="Git is installed"
                  ok={checks.gitVersion !== null}
                  detail={
                    checks.gitVersion ??
                    'Agents keep their work in Git. Install Git for Windows from git-scm.com, then press Check again.'
                  }
                />
                <Requirement
                  label={`${BRAND.aiName} is set up`}
                  ok={checks.aiConfigured}
                  detail={
                    checks.aiConfigured
                      ? `The built-in agent can use ${sameAsAi}.`
                      : `The built-in agent needs a model. Set up ${BRAND.aiName}, or choose another model in the next step.`
                  }
                  action={
                    checks.aiConfigured ? undefined : (
                      <Button size="sm" onClick={onSetUpAi}>
                        Set up AI…
                      </Button>
                    )
                  }
                />
                <Requirement
                  label="The built-in agent is installed"
                  ok={checks.runtimePresent}
                  detail={
                    checks.runtimePresent
                      ? `It comes with ${BRAND.name}.`
                      : `It comes with ${BRAND.name} but is missing. Reinstall ${BRAND.name} to bring it back. Agents you connect yourself still work.`
                  }
                />
              </ul>
            )}
            {failing > 0 && (
              <p className="nexus-agent-setup__hint">
                You can turn agents on now and fix {failing === 1 ? 'this' : 'these'} later.
              </p>
            )}
            <div>
              <Button size="sm" variant="ghost" loading={checking} onClick={() => void check()}>
                Check again
              </Button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <RadioGroup legend="The built-in agent uses">
              <Radio
                name="agent-setup-model"
                label={`Same as ${BRAND.aiName}`}
                hint={sameAsAi}
                checked={!ownModel}
                onChange={() => setOwnModel(false)}
              />
              <Radio
                name="agent-setup-model"
                label="Another model"
                checked={ownModel}
                onChange={() => {
                  setOwnModel(true)
                  if (!model) setModel(AGENT_DEFAULT_MODELS[provider] ?? '')
                }}
              />
            </RadioGroup>
            {ownModel && (
              <div className="nexus-agent-setup__pair">
                <Select
                  label="Provider"
                  options={AGENT_PROVIDER_OPTIONS}
                  value={provider}
                  onChange={(event) => {
                    setProvider(event.target.value)
                    setModel(AGENT_DEFAULT_MODELS[event.target.value] ?? '')
                  }}
                />
                <TextField
                  label="Model"
                  value={model}
                  placeholder="For example gpt-4o"
                  onChange={(event) => setModel(event.target.value)}
                />
              </div>
            )}
            <p className="nexus-agent-setup__hint">
              Agents need a model that is good at using tools: reading files, running commands and
              committing. Small models that run on this PC may struggle. Keys and addresses come
              from Settings › AI, and each project can choose its own model in its settings.
            </p>
          </>
        )}

        {step === 4 && (
          <>
            <NumberField
              label="Agents at once"
              min={1}
              max={4}
              value={concurrency}
              onChange={setConcurrency}
              hint="In each project, up to 4. Each run needs its own copy of the project."
            />
            <Switch
              label="Run queued tasks automatically"
              hint="Off: an agent starts only when you press Start this task in the queue. Each project can change this in its settings."
              checked={autoRun}
              onChange={(event) => setAutoRun(event.target.checked)}
            />
          </>
        )}
      </div>
    </Dialog>
  )
}

function Requirement({
  label,
  ok,
  detail,
  action
}: {
  label: string
  ok: boolean
  detail: string
  action?: React.ReactNode
}) {
  return (
    <li className="nexus-agent-setup__check">
      <div className="nexus-agent-setup__check-head">
        <strong>{label}</strong>
        <Badge tone={ok ? 'success' : 'warning'}>{ok ? 'Ready' : 'Needs attention'}</Badge>
      </div>
      <p className="nexus-agent-setup__hint">{detail}</p>
      {action}
    </li>
  )
}
