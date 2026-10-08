import { useState } from 'react'
import type { AIProvider, RendererConfig } from '@shared/nexus-api'
import { DEFAULT_NEXUS_AI_SYSTEM_PROMPT } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { useFeatures } from '../../../navigation/features'
import {
  Button,
  InlineAlert,
  Select,
  Switch,
  TextArea,
  TextField,
  type SelectOption
} from '../../../ui'
import { Sparkles } from '../../../ui/icons'
import { AiKeyField } from '../AiKeyField'
import {
  CUSTOM_MODEL_VALUE,
  getModelOptions,
  normalizeModelForPreset,
  readRefreshedModelOptions,
  writeRefreshedModelOptions
} from '../model-options'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'

const PROVIDERS: SelectOption[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google' },
  { value: 'custom', label: 'Custom or local (OpenAI-compatible)' }
]

const PROVIDER_DEFAULTS: Record<AIProvider, { baseUrl: string; model: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-sonnet-20240620' },
  google: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-1.5-pro' },
  custom: { baseUrl: '', model: '' }
}

const PROVIDER_NAMES: Record<AIProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  custom: 'a custom provider'
}

/** Settings › AI: the provider status first, then the setup and options. */
export function AiSection() {
  const { config } = useSettings()
  const features = useFeatures()
  // Until P7.1's guided setup, "Set up AI" opens the provider form here.
  const [settingUp, setSettingUp] = useState(false)

  if (!features.ai && !settingUp) {
    return (
      <SettingsGroup title={`${BRAND.aiName} isn't set up`}>
        <p className="nexus-settings-text">
          {BRAND.aiName} can suggest tasks, break goals down, draft decisions and summarise your
          projects. It's optional: everything else works without it. You need an account with an AI
          provider, or a model running on this computer.
        </p>
        <div>
          <Button variant="primary" icon={Sparkles} onClick={() => setSettingUp(true)}>
            Set up AI
          </Button>
        </div>
      </SettingsGroup>
    )
  }

  return (
    <>
      {features.ai ? (
        <InlineAlert tone="success" title={`${BRAND.aiName} is set up`}>
          Using {config.ai.model} from {PROVIDER_NAMES[config.ai.provider]}.
        </InlineAlert>
      ) : (
        <InlineAlert tone="info" title={`Finish setting up ${BRAND.aiName}`}>
          Choose a provider, add your key and pick a model.
        </InlineAlert>
      )}
      <ProviderGroup config={config} />
      <OptionsGroup config={config} />
    </>
  )
}

function ProviderGroup({ config }: { config: RendererConfig }) {
  const { saveConfig, setConfig, setError } = useSettings()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshStatus, setRefreshStatus] = useState<{ text: string; isError: boolean } | null>(
    null
  )
  const [testResult, setTestResult] = useState<{ text: string; isError: boolean } | null>(null)
  const [testing, setTesting] = useState(false)
  // Bumped after the stored list changes so the picker re-reads it.
  const [, setListVersion] = useState(0)

  const { provider, baseUrl } = config.ai
  const refreshed = readRefreshedModelOptions(provider, baseUrl)
  const modelOptions = refreshed ?? getModelOptions(provider, baseUrl)
  const normalizedModel = normalizeModelForPreset(config.ai.model, baseUrl)
  const hasPreset = modelOptions.some((option) => option.value === normalizedModel)
  const selectedModel = hasPreset ? normalizedModel : CUSTOM_MODEL_VALUE

  const refreshModels = async () => {
    setRefreshing(true)
    setRefreshStatus(null)
    const result = await window.nexusAPI.listAIModels()
    setRefreshing(false)
    if (!result.ok) return setRefreshStatus({ text: result.error, isError: true })
    writeRefreshedModelOptions(
      provider,
      baseUrl,
      result.value.map((model) => ({ value: model.id, label: model.label }))
    )
    setListVersion((version) => version + 1)
    setRefreshStatus({ text: `Found ${result.value.length} models.`, isError: false })
  }

  const testConnection = async () => {
    setTesting(true)
    setTestResult(null)
    const result = await window.nexusAPI.testAIConnection()
    setTesting(false)
    setTestResult(
      result.ok
        ? {
            text: `Connected. ${result.value.model} answered in ${result.value.responseMs} ms.`,
            isError: false
          }
        : { text: result.error, isError: true }
    )
  }

  return (
    <SettingsGroup title="Provider">
      <Select
        label="Provider"
        options={PROVIDERS}
        value={provider}
        onChange={(event) => {
          const next = event.target.value as AIProvider
          void saveConfig({ ai: { provider: next, ...PROVIDER_DEFAULTS[next] } })
        }}
      />
      <div className="nexus-settings-row">
        <span className="nexus-settings-label" id="ai-key-label">
          API key
        </span>
        <AiKeyField
          ai={config.ai}
          saveConfig={saveConfig}
          onCleared={setConfig}
          setError={setError}
        />
        <p className="nexus-settings-hint">
          Stored encrypted for your Windows user. A local model may not need one.
        </p>
      </div>
      {provider === 'custom' && (
        <TextField
          label="Address"
          value={config.ai.baseUrl}
          placeholder="For example http://localhost:11434/v1"
          hint="The OpenAI-compatible address of your provider or local model."
          onChange={(event) => void saveConfig({ ai: { baseUrl: event.target.value } })}
        />
      )}
      <div className="nexus-settings-row">
        <Select
          label="Model"
          id="ai-model-select"
          value={selectedModel}
          hint="Choose one from the list, or enter another model's ID."
          onChange={(event) => {
            const model = event.target.value
            if (model === CUSTOM_MODEL_VALUE) {
              if (hasPreset) void saveConfig({ ai: { model: '' } })
              return
            }
            void saveConfig({ ai: { model } })
          }}
        >
          {modelOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <option value={CUSTOM_MODEL_VALUE}>Another model…</option>
        </Select>
        <div className="nexus-settings-inline-actions">
          <Button
            size="sm"
            loading={refreshing}
            onClick={() => void refreshModels()}
            title="Ask the provider which models your key can use"
          >
            Refresh list
          </Button>
          {refreshed && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                writeRefreshedModelOptions(provider, baseUrl, null)
                setListVersion((version) => version + 1)
                setRefreshStatus(null)
              }}
            >
              Use the built-in list
            </Button>
          )}
        </div>
        {refreshStatus && (
          <p
            className={refreshStatus.isError ? 'nexus-settings-error' : 'nexus-settings-hint'}
            role={refreshStatus.isError ? 'alert' : 'status'}
          >
            {refreshStatus.text}
          </p>
        )}
      </div>
      {selectedModel === CUSTOM_MODEL_VALUE && (
        <TextField
          label="Model ID"
          value={config.ai.model}
          placeholder="For example my-provider-model"
          onChange={(event) => void saveConfig({ ai: { model: event.target.value } })}
        />
      )}
      <div className="nexus-settings-inline-actions">
        <Button loading={testing} onClick={() => void testConnection()}>
          Test connection
        </Button>
        {testResult && (
          <span
            className={testResult.isError ? 'nexus-settings-error' : 'nexus-settings-hint'}
            role={testResult.isError ? 'alert' : 'status'}
          >
            {testResult.text}
          </span>
        )}
      </div>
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
