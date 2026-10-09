import { useEffect, useState } from 'react'
import type {
  AIEffortLevel,
  AIEffortSetting,
  AIModelEffortSupport,
  AIPrivacyStatement,
  RendererConfig
} from '@shared/nexus-api'
import { AI_EFFORT_LEVELS, DEFAULT_NEXUS_AI_SYSTEM_PROMPT } from '@shared/nexus-api'
import { presetForSettings } from '@shared/ai-presets'
import { useFeatures } from '../../../navigation/features'
import { Button, InlineAlert, Select, Switch, TextArea } from '../../../ui'
import { Sparkles } from '../../../ui/icons'
import { AiSetupDialog } from '../AiSetupDialog'
import { CommittedNumberField, SettingsGroup, useSettings } from '../settings-form'
import { t } from '@shared/i18n'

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
        <SettingsGroup title={t('ai:aiSection.isntSetUp')}>
          <p className="nexus-settings-text">{t('ai:aiSection.canSuggestTasksBreak')}</p>
          <div>
            <Button variant="primary" icon={Sparkles} onClick={() => setSettingUp(true)}>
              {t('ai:aiSection.setUpAi')}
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
            text: t('ai:aiSection.connectedAnsweredMs', {
              model: result.value.model,
              responseMs: result.value.responseMs
            })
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
      title={t('ai:aiSection.setUp')}
      actions={
        <Button size="sm" onClick={onChange}>
          {t('ai:aiSection.change')}
        </Button>
      }
    >
      <dl className="nexus-settings-facts">
        <div>
          <dt>{t('ai:aiSection.provider')}</dt>
          <dd>
            {preset.label}
            {preset.kind === 'local' ? t('ai:aiSection.pc') : ''}
          </dd>
        </div>
        <div>
          <dt>{t('ai:aiSection.model')}</dt>
          <dd>{config.ai.model}</dd>
        </div>
        <div>
          <dt>{t('ai:aiSection.address')}</dt>
          <dd>
            <code>{address}</code>
          </dd>
        </div>
        <div>
          <dt>{t('ai:aiSection.key')}</dt>
          <dd>
            {config.ai.hasApiKey
              ? t('ai:aiSection.savedEnding', { hint: config.ai.apiKeyHint || '••••' })
              : t('ai:aiSection.noneNeeded')}
          </dd>
        </div>
      </dl>
      <div className="nexus-settings-inline-actions">
        <Button loading={testing} onClick={() => void testConnection()}>
          {t('ai:aiSection.testConnection')}
        </Button>
        {config.ai.hasApiKey && (
          <Button variant="ghost" onClick={() => void removeKey()}>
            {t('ai:aiSection.removeKey')}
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
      title={t('ai:aiSection.whatSends')}
      description={t('ai:aiSection.sendsSomethingOnlyWhen')}
    >
      <div className="nexus-settings-row">
        <h4 className="nexus-settings-label">{t('ai:aiSection.whereGoes')}</h4>
        <p className="nexus-settings-text">
          {!destination.configured
            ? t('ai:aiSection.nowhereYetIsntSet')
            : destination.local
              ? t('ai:aiSection.pcEverythingStaysComputer', {
                  providerName: destination.providerName,
                  url: destination.url
                })
              : t('ai:aiSection.overInternetProvidersOwn', {
                  providerName: destination.providerName,
                  url: destination.url
                })}
        </p>
      </div>
      <div className="nexus-settings-row">
        <h4 className="nexus-settings-label">{t('ai:aiSection.whatCanSent')}</h4>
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
        <h4 className="nexus-settings-label">{t('ai:aiSection.whatNeverSent')}</h4>
        <ul className="nexus-settings-bullets">
          {statement.neverSent.map((line) => (
            <li key={line} className="nexus-settings-text">
              {line}
            </li>
          ))}
        </ul>
      </div>
      <p className="nexus-settings-hint">{t('ai:aiSection.keepOneProjectOut')}</p>
    </SettingsGroup>
  )
}

function OptionsGroup({ config }: { config: RendererConfig }) {
  const { saveConfig } = useSettings()
  const ai = config.ai
  return (
    <>
      <SettingsGroup title={t('ai:aiSection.chat')}>
        <Select
          label={t('ai:aiSection.sendMessage')}
          value={config.ui.sendMessageOn}
          options={[
            { value: 'enter', label: t('ai:aiSection.enterShiftEnterNew') },
            { value: 'ctrlEnter', label: t('ai:aiSection.ctrlEnter') }
          ]}
          hint={t('ai:aiSection.appliesChatProjectNotes')}
          onChange={(event) =>
            void saveConfig({
              ui: { sendMessageOn: event.target.value as RendererConfig['ui']['sendMessageOn'] }
            })
          }
        />
        <TextArea
          label={t('ai:aiSection.instructions')}
          value={ai.systemPrompt}
          rows={4}
          placeholder={DEFAULT_NEXUS_AI_SYSTEM_PROMPT}
          hint={t('ai:aiSection.whatToldBeforeEvery')}
          onChange={(event) => void saveConfig({ ai: { systemPrompt: event.target.value } })}
        />
      </SettingsGroup>

      <SettingsGroup title={t('ai:aiSection.privacy')}>
        <Select
          label={t('ai:aiSection.modelCanReadImages')}
          value={ai.vision}
          options={[
            { value: 'auto', label: t('ai:aiSection.automaticSendImagesFall') },
            { value: 'on', label: t('ai:aiSection.yes') },
            { value: 'off', label: t('ai:aiSection.no') }
          ]}
          hint={t('ai:aiSection.libraryImagesGoAi')}
          onChange={(event) =>
            void saveConfig({
              ai: { vision: event.target.value as RendererConfig['ai']['vision'] }
            })
          }
        />
        <Switch
          label={t('ai:aiSection.scheduledImprovementReviews')}
          hint={t('ai:aiSection.whenSendsEachProjects')}
          checked={ai.improvementReviewEnabled}
          onChange={(event) =>
            void saveConfig({ ai: { improvementReviewEnabled: event.target.checked } })
          }
        />
        {ai.improvementReviewEnabled && (
          <CommittedNumberField
            label={t('ai:aiSection.reviewEvery')}
            unit={t('common:unit.minutes')}
            min={15}
            max={24 * 60}
            value={Math.round(ai.improvementReviewIntervalMs / 60000)}
            onCommit={(minutes) =>
              void saveConfig({ ai: { improvementReviewIntervalMs: minutes * 60000 } })
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup title={t('ai:aiSection.response')}>
        <EffortField config={config} />
        <CommittedNumberField
          label={t('ai:aiSection.creativityTemperature')}
          min={0}
          max={2}
          step={0.1}
          value={ai.temperature}
          hint={t('ai:aiSection.lowerGivesSteadierAnswers')}
          onCommit={(temperature) => void saveConfig({ ai: { temperature } })}
        />
        <CommittedNumberField
          label={t('ai:aiSection.longestAnswer')}
          unit={t('common:unit.tokens')}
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

function effortLabel(level: AIEffortLevel): string {
  switch (level) {
    case 'minimal':
      return t('ai:aiSection.effortLevel_minimal')
    case 'low':
      return t('ai:aiSection.effortLevel_low')
    case 'medium':
      return t('ai:aiSection.effortLevel_medium')
    case 'high':
      return t('ai:aiSection.effortLevel_high')
    case 'xhigh':
      return t('ai:aiSection.effortLevel_xhigh')
    case 'max':
      return t('ai:aiSection.effortLevel_max')
  }
}

/**
 * What each provider said about a model's effort levels, kept for the session
 * so reopening Settings does not ask again (a check can send test requests).
 */
const effortSupportCache = new Map<string, AIModelEffortSupport>()

/**
 * Settings › AI "Effort". The levels come from the model's provider
 * (`getAIModelEffortSupport`); a level it did not name is greyed out, and the
 * whole field is when the model has none.
 */
export function EffortField({ config }: { config: RendererConfig }) {
  const { saveConfig } = useSettings()
  const { provider, baseUrl, model, effort } = config.ai
  const key = `${provider} ${baseUrl} ${model}`
  const [support, setSupport] = useState<AIModelEffortSupport | null>(
    () => effortSupportCache.get(key) ?? null
  )
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const cached = attempt === 0 ? effortSupportCache.get(key) : undefined
    setSupport(cached ?? null)
    setError(null)
    if (cached || !model.trim()) return
    let cancelled = false
    void window.nexusAPI.getAIModelEffortSupport().then((result) => {
      if (cancelled) return
      if (result.ok) {
        effortSupportCache.set(key, result.value)
        setSupport(result.value)
      } else setError(result.error)
    })
    return () => {
      cancelled = true
    }
  }, [key, model, attempt])

  // A saved level the model does not take is cleared, never sent.
  useEffect(() => {
    if (support && effort && !support.levels.includes(effort)) {
      void saveConfig({ ai: { effort: '' } })
    }
  }, [support, effort, saveConfig])

  const levels = support?.levels ?? []
  const hint = error
    ? t('ai:aiSection.effortCouldNotCheck', { model, error })
    : !support
      ? t('ai:aiSection.effortChecking', { model })
      : levels.length === 0
        ? t('ai:aiSection.effortNotSupported', { model })
        : support.source === 'listing'
          ? t('ai:aiSection.effortFromListing', { model })
          : t('ai:aiSection.effortFromTest', { model })

  return (
    <div>
      <Select
        label={t('ai:aiSection.effort')}
        value={levels.includes(effort as never) ? effort : ''}
        disabled={levels.length === 0}
        options={[
          { value: '', label: t('ai:aiSection.effortDefault') },
          ...AI_EFFORT_LEVELS.map((level) => ({
            value: level,
            label: effortLabel(level),
            disabled: !levels.includes(level)
          }))
        ]}
        hint={hint}
        onChange={(event) =>
          void saveConfig({ ai: { effort: event.target.value as AIEffortSetting } })
        }
      />
      {error && (
        <Button size="sm" variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
          {t('ai:aiSection.effortCheckAgain')}
        </Button>
      )}
    </div>
  )
}
