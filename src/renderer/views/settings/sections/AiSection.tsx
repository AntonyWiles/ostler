import { useEffect, useState } from 'react'
import type { AIPrivacyStatement, RendererConfig } from '@shared/nexus-api'
import { DEFAULT_NEXUS_AI_SYSTEM_PROMPT } from '@shared/nexus-api'
import { presetForSettings } from '@shared/ai-presets'
import { BRAND } from '@shared/brand'
import { useFeatures } from '../../../navigation/features'
import { Button, InlineAlert, Select, Switch, TextArea } from '../../../ui'
import { Sparkles } from '../../../ui/icons'
import { AiSetupDialog } from '../AiSetupDialog'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'

/** Settings › AI: the provider status first, then what is sent, then the options. */
export function AiSection() {
  const { config, saveConfig, setConfig } = useSettings()
  const features = useFeatures()
  const [settingUp, setSettingUp] = useState(false)

  const dialog = settingUp && (
    <AiSetupDialog
      config={config}
      onClose={() => setSettingUp(false)}
      saveConfig={saveConfig}
      onKeyCleared={setConfig}
    />
  )

  if (!features.ai) {
    return (
      <>
        <SettingsGroup title={`${BRAND.aiName} isn't set up`}>
          <p className="nexus-settings-text">
            {BRAND.aiName} can suggest tasks, break goals down, draft decisions and summarise your
            projects. It's optional: everything else works without it. Use a free model that runs on
            this PC, such as Ollama or LM Studio, or an account with an AI provider.
          </p>
          <div>
            <Button variant="primary" icon={Sparkles} onClick={() => setSettingUp(true)}>
              Set up AI
            </Button>
          </div>
        </SettingsGroup>
        <PrivacyGroup config={config} />
        {dialog}
      </>
    )
  }

  return (
    <>
      <ConnectionGroup config={config} onChange={() => setSettingUp(true)} />
      <PrivacyGroup config={config} />
      <OptionsGroup config={config} />
      {dialog}
    </>
  )
}

/** The current provider, model and key, with "Change…" and a test. */
function ConnectionGroup({ config, onChange }: { config: RendererConfig; onChange: () => void }) {
  const { setConfig, setError } = useSettings()
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  const preset = presetForSettings(config.ai)
  const address = config.ai.baseUrl || preset.defaultBaseUrl

  const testConnection = async () => {
    setTesting(true)
    setTest(null)
    const result = await window.nexusAPI.testAIConnection()
    setTesting(false)
    setTest(
      result.ok
        ? {
            ok: true,
            text: `Connected. ${result.value.model} answered in ${result.value.responseMs} ms.`
          }
        : { ok: false, text: result.error }
    )
  }

  const removeKey = async () => {
    setError(null)
    const result = await window.nexusAPI.clearAiApiKey()
    if (result.ok) setConfig(result.value)
    else setError(result.error)
  }

  return (
    <SettingsGroup
      title={`${BRAND.aiName} is set up`}
      actions={
        <Button size="sm" onClick={onChange}>
          Change…
        </Button>
      }
    >
      <dl className="nexus-settings-facts">
        <div>
          <dt>Provider</dt>
          <dd>
            {preset.label}
            {preset.kind === 'local' ? ', on this PC' : ''}
          </dd>
        </div>
        <div>
          <dt>Model</dt>
          <dd>{config.ai.model}</dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd>
            <code>{address}</code>
          </dd>
        </div>
        <div>
          <dt>Key</dt>
          <dd>
            {config.ai.hasApiKey
              ? `Saved, ending ${config.ai.apiKeyHint || '••••'}`
              : 'None needed'}
          </dd>
        </div>
      </dl>
      <div className="nexus-settings-inline-actions">
        <Button loading={testing} onClick={() => void testConnection()}>
          Test connection
        </Button>
        {config.ai.hasApiKey && (
          <Button variant="ghost" onClick={() => void removeKey()}>
            Remove key
          </Button>
        )}
      </div>
      {test && (
        <InlineAlert tone={test.ok ? 'success' : 'danger'} onDismiss={() => setTest(null)}>
          {test.text}
        </InlineAlert>
      )}
    </SettingsGroup>
  )
}

/** "What Nexus AI sends": main's statement (`ai-privacy.ts`), as it stands for these settings. */
function PrivacyGroup({ config }: { config: RendererConfig }) {
  const [statement, setStatement] = useState<AIPrivacyStatement | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.nexusAPI.getAIPrivacy().then((result) => {
      if (!cancelled && result.ok) setStatement(result.value)
    })
    return () => {
      cancelled = true
    }
  }, [config.ai.provider, config.ai.baseUrl, config.ai.model, config.ai.hasApiKey])

  if (!statement) return null
  const { destination } = statement
  return (
    <SettingsGroup
      title={`What ${BRAND.aiName} sends`}
      description={`${BRAND.aiName} sends something only when you ask it to, and only about the project you ask about.`}
    >
      <div className="nexus-settings-row">
        <h4 className="nexus-settings-label">Where it goes</h4>
        <p className="nexus-settings-text">
          {!destination.configured
            ? `Nowhere yet: ${BRAND.aiName} isn't set up.`
            : destination.local
              ? `To ${destination.providerName} at ${destination.url}, on this PC. Everything stays on this computer.`
              : `To ${destination.providerName} at ${destination.url}, over the internet. The provider's own terms cover what it keeps.`}
        </p>
      </div>
      <div className="nexus-settings-row">
        <h4 className="nexus-settings-label">What can be sent</h4>
        <ul className="nexus-settings-bullets">
          {statement.canSend.map((entry) => (
            <li key={entry.id}>
              <span className="nexus-settings-text">{entry.label}.</span>{' '}
              <span className="nexus-settings-hint">{entry.detail}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="nexus-settings-row">
        <h4 className="nexus-settings-label">What is never sent</h4>
        <ul className="nexus-settings-bullets">
          {statement.neverSent.map((line) => (
            <li key={line} className="nexus-settings-text">
              {line}
            </li>
          ))}
        </ul>
      </div>
      <p className="nexus-settings-hint">
        To keep one project out of {BRAND.aiName} entirely, open its settings and turn off "
        {BRAND.aiName} can read this project".
      </p>
    </SettingsGroup>
  )
}

function OptionsGroup({ config }: { config: RendererConfig }) {
  const { saveConfig } = useSettings()
  const ai = config.ai
  return (
    <>
      <SettingsGroup title="Chat">
        <Select
          label="Send a message with"
          value={config.ui.sendMessageOn}
          options={[
            { value: 'enter', label: 'Enter (Shift+Enter for a new line)' },
            { value: 'ctrlEnter', label: 'Ctrl+Enter' }
          ]}
          hint={`Applies to ${BRAND.aiName} chat and the project notes chat.`}
          onChange={(event) =>
            void saveConfig({
              ui: { sendMessageOn: event.target.value as RendererConfig['ui']['sendMessageOn'] }
            })
          }
        />
        <TextArea
          label="Instructions"
          value={ai.systemPrompt}
          rows={4}
          placeholder={DEFAULT_NEXUS_AI_SYSTEM_PROMPT}
          hint={`What ${BRAND.aiName} is told before every conversation.`}
          onChange={(event) => void saveConfig({ ai: { systemPrompt: event.target.value } })}
        />
      </SettingsGroup>

      <SettingsGroup title="Privacy">
        <Select
          label="Model can read images"
          value={ai.vision}
          options={[
            { value: 'auto', label: 'Automatic (send images, fall back if refused)' },
            { value: 'on', label: 'Yes' },
            { value: 'off', label: 'No' }
          ]}
          hint={`Library images go to the AI provider when the model can read them. Otherwise, or if the provider refuses an image, ${BRAND.name} sends each image's title, summary and caption instead and says so.`}
          onChange={(event) =>
            void saveConfig({
              ai: { vision: event.target.value as RendererConfig['ai']['vision'] }
            })
          }
        />
        <Switch
          label="Scheduled improvement reviews"
          hint={`When on, ${BRAND.name} sends each project's recent activity (changed file names, commit messages and authors, and tasks) to your AI provider on a timer, without asking each time. It's the only feature that contacts a provider by itself.`}
          checked={ai.improvementReviewEnabled}
          onChange={(event) =>
            void saveConfig({ ai: { improvementReviewEnabled: event.target.checked } })
          }
        />
        {ai.improvementReviewEnabled && (
          <CommittedNumberField
            label="Review every"
            unit="minutes"
            min={15}
            max={24 * 60}
            value={Math.round(ai.improvementReviewIntervalMs / 60000)}
            onCommit={(minutes) =>
              void saveConfig({ ai: { improvementReviewIntervalMs: minutes * 60000 } })
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup title="Response">
        <CommittedNumberField
          label="Creativity (temperature)"
          min={0}
          max={2}
          step={0.1}
          value={ai.temperature}
          hint="Lower gives steadier answers; higher gives more varied ones. 0.7 suits most uses."
          onCommit={(temperature) => void saveConfig({ ai: { temperature } })}
        />
        <CommittedNumberField
          label="Longest answer"
          unit="tokens"
          min={256}
          max={200000}
          step={256}
          value={ai.maxTokens}
          onCommit={(maxTokens) => void saveConfig({ ai: { maxTokens: Math.floor(maxTokens) } })}
        />
      </SettingsGroup>
    </>
  )
}
