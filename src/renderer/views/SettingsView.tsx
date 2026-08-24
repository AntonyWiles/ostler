import React, { useState, useEffect, useCallback, useRef } from 'react'
import './SettingsView.css'
import type {
  WatchedProject,
  NexusConfig,
  NexusConfigUpdate,
  AIProvider,
  DatabaseStats
} from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'

const DEFAULT_SYSTEM_PROMPT = `You are Nexus, an AI assistant for project management and monitoring. You have read-only access to project metadata — you can see file changes, Git history, agent sessions, and project health. You help the user understand what's happening across their projects, identify issues, and provide insights. You NEVER suggest modifying project files directly. You are an observer and advisor only.`

const CUSTOM_MODEL_VALUE = '__custom_model__'

type ModelOption = {
  value: string
  label: string
}

const OPENAI_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-5.6-sol', label: 'GPT 5.6 Sol (Responses)' },
  { value: 'gpt-5.6-terra', label: 'GPT 5.6 Terra (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'gpt-5.5', label: 'GPT 5.5 (Responses)' },
  { value: 'gpt-5.4', label: 'GPT 5.4 (Responses)' },
  { value: 'gpt-5.3-codex', label: 'GPT 5.3 Codex (Responses)' },
  { value: 'gpt-5.2', label: 'GPT 5.2 (Responses)' },
  { value: 'gpt-5', label: 'GPT 5 (Responses)' },
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
  { value: 'gpt-4.1', label: 'GPT-4.1' },
  { value: 'gpt-4.1-mini', label: 'GPT-4.1 mini' }
]

const ANTHROPIC_MODEL_OPTIONS: ModelOption[] = [
  { value: 'claude-3-5-sonnet-20240620', label: 'Claude 3.5 Sonnet' },
  { value: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' },
  { value: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet' },
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus 4' }
]

const GOOGLE_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
  { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }
]

const OPEN_CODE_GO_MODEL_OPTIONS: ModelOption[] = [
  { value: 'grok-4.5', label: 'Grok 4.5 (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'muse-spark-1.2-contributor', label: 'Muse Spark 1.2 Contributor (Responses)' },
  { value: 'glm-5.3', label: 'GLM 5.3' },
  { value: 'glm-5.2', label: 'GLM 5.2' },
  { value: 'glm-5.1', label: 'GLM 5.1' },
  { value: 'kimi-k3', label: 'Kimi K3' },
  { value: 'kimi-k2.7-code', label: 'Kimi K2.7 Code' },
  { value: 'kimi-k2.6', label: 'Kimi K2.6' },
  { value: 'kimi-k2.5', label: 'Kimi K2.5' },
  { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { value: 'mimo-v2.5', label: 'MiMo V2.5' },
  { value: 'mimo-v2.5-pro', label: 'MiMo V2.5 Pro' },
  { value: 'mimo-v2-pro', label: 'MiMo V2 Pro' },
  { value: 'mimo-v2-omni', label: 'MiMo V2 Omni' },
  { value: 'glm-5', label: 'GLM 5' },
  { value: 'hy3-preview', label: 'Hy3 Preview' },
  { value: 'hy3', label: 'Hy3' },
  { value: 'minimax-m3', label: 'MiniMax M3 (Messages)' },
  { value: 'minimax-m2.7', label: 'MiniMax M2.7 (Messages)' },
  { value: 'minimax-m2.5', label: 'MiniMax M2.5 (Messages)' },
  { value: 'qwen3.8-max', label: 'Qwen 3.8 Max (Messages)' },
  { value: 'qwen3.7-max', label: 'Qwen 3.7 Max (Messages)' },
  { value: 'qwen3.7-plus', label: 'Qwen 3.7 Plus (Messages)' },
  { value: 'qwen3.6-plus', label: 'Qwen 3.6 Plus (Messages)' },
  { value: 'qwen3.5-plus', label: 'Qwen 3.5 Plus (Messages)' }
]

const OPEN_CODE_ZEN_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-5.6-sol', label: 'GPT 5.6 Sol (Responses)' },
  { value: 'gpt-5.6-terra', label: 'GPT 5.6 Terra (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'gpt-5.5', label: 'GPT 5.5 (Responses)' },
  { value: 'gpt-5.4', label: 'GPT 5.4 (Responses)' },
  { value: 'gpt-5.3-codex', label: 'GPT 5.3 Codex (Responses)' },
  { value: 'gpt-5.2', label: 'GPT 5.2 (Responses)' },
  { value: 'gpt-5', label: 'GPT 5 (Responses)' },
  { value: 'grok-4.6', label: 'Grok 4.6 (Responses)' },
  { value: 'grok-4.5', label: 'Grok 4.5 (Responses)' },
  { value: 'muse-spark-1.2', label: 'Muse Spark 1.2 (Responses)' },
  { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { value: 'glm-5.2', label: 'GLM 5.2' },
  { value: 'glm-5.1', label: 'GLM 5.1' },
  { value: 'kimi-k3', label: 'Kimi K3' },
  { value: 'kimi-k2.7-code', label: 'Kimi K2.7 Code' },
  { value: 'claude-opus-5', label: 'Claude Opus 5 (Messages)' },
  { value: 'claude-opus-4-6', label: 'Claude Opus 4.6 (Messages)' },
  { value: 'claude-sonnet-5', label: 'Claude Sonnet 5 (Messages)' },
  { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Messages)' },
  { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Messages)' },
  { value: 'qwen3.7-max', label: 'Qwen 3.7 Max (Messages)' },
  { value: 'qwen3.7-plus', label: 'Qwen 3.7 Plus (Messages)' },
  { value: 'qwen3.6-plus', label: 'Qwen 3.6 Plus (Messages)' },
  { value: 'qwen3.5-plus', label: 'Qwen 3.5 Plus (Messages)' }
]

const CUSTOM_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
  { value: 'gpt-4.1', label: 'GPT-4.1' }
]

function getModelOptions(provider: AIProvider, baseUrl: string): ModelOption[] {
  if (provider === 'openai') return OPENAI_MODEL_OPTIONS
  if (provider === 'anthropic') return ANTHROPIC_MODEL_OPTIONS
  if (provider === 'google') return GOOGLE_MODEL_OPTIONS

  const normalizedBaseUrl = normalizeModelBaseUrl(baseUrl)
  if (normalizedBaseUrl === 'https://opencode.ai/zen/go/v1') {
    return OPEN_CODE_GO_MODEL_OPTIONS
  }
  if (normalizedBaseUrl === 'https://opencode.ai/zen/v1') {
    return OPEN_CODE_ZEN_MODEL_OPTIONS
  }
  return CUSTOM_MODEL_OPTIONS
}

function normalizeModelForPreset(model: string, baseUrl: string): string {
  const normalizedBaseUrl = normalizeModelBaseUrl(baseUrl)
  if (
    normalizedBaseUrl !== 'https://opencode.ai/zen/go/v1' &&
    normalizedBaseUrl !== 'https://opencode.ai/zen/v1'
  ) {
    return model
  }

  return model.replace(/^opencode(?:-go)?\//i, '')
}

function normalizeModelBaseUrl(baseUrl: string): string {
  return baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|responses|messages)$/i, '')
    .toLowerCase()
}

type TabId =
  | 'projects'
  | 'ai'
  | 'hermes'
  | 'watcher'
  | 'harness'
  | 'notifications'
  | 'git'
  | 'database'
  | 'about'

export function SettingsView() {
  const { projects, refreshProjects } = useNexus()
  const [activeTab, setActiveTab] = useState<TabId>('projects')
  const [config, setConfig] = useState<NexusConfig | null>(null)
  const [editingProject, setEditingProject] = useState<string | null>(null)
  const [editFormData, setEditFormData] = useState<Partial<WatchedProject>>({})
  const [testResult, setTestResult] = useState<string | null>(null)
  const [hermesTestResult, setHermesTestResult] = useState<string | null>(null)
  const [hermesFolderResult, setHermesFolderResult] = useState<string | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [configNotice, setConfigNotice] = useState<string | null>(null)
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null)
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null)
  const [pendingProjectName, setPendingProjectName] = useState('')
  const [isAddingProject, setIsAddingProject] = useState(false)
  const configSaveQueue = useRef(Promise.resolve())
  const settingsProjects = config?.projects ?? projects

  const loadData = useCallback(async () => {
    try {
      const configRes = await window.nexusAPI.getConfig()
      if (configRes.ok) setConfig(configRes.value)

      await refreshProjects()

      const statsRes = await window.nexusAPI.getDatabaseStats()
      if (statsRes.ok) setDbStats(statsRes.value)
    } catch (e) {
      console.error('Failed to load settings data', e)
    }
  }, [refreshProjects])

  useEffect(() => {
    loadData()
  }, [loadData])

  const saveConfig = (updates: NexusConfigUpdate) => {
    const save = async () => {
      setConfigError(null)
      const result = await window.nexusAPI.updateConfig(updates)
      if (result.ok) {
        setConfig(result.value)
      } else {
        setConfigError(result.error)
      }
    }

    const queuedSave = configSaveQueue.current.then(save, save)
    configSaveQueue.current = queuedSave.catch(() => undefined)
    return queuedSave
  }

  const handleAddProject = async () => {
    setConfigError(null)
    const res = await window.nexusAPI.browseForFolder()
    if (res.ok && res.value) {
      const folderName =
        res.value
          .replace(/[\\/]+$/, '')
          .split(/[\\/]/)
          .pop() || ''
      setPendingProjectPath(res.value)
      setPendingProjectName(folderName)
    } else if (!res.ok) {
      setConfigError(res.error)
    }
  }

  const cancelAddProject = () => {
    if (isAddingProject) return
    setPendingProjectPath(null)
    setPendingProjectName('')
  }

  const confirmAddProject = async () => {
    if (!pendingProjectPath) return

    const name = pendingProjectName.trim()
    if (!name) {
      setConfigError('A display name is required.')
      return
    }

    setConfigError(null)
    setIsAddingProject(true)
    try {
      const addResult = await window.nexusAPI.addProject(pendingProjectPath, name)
      if (addResult.ok) {
        setPendingProjectPath(null)
        setPendingProjectName('')
        await loadData()
      } else {
        setConfigError(addResult.error)
      }
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : String(error))
    } finally {
      setIsAddingProject(false)
    }
  }

  const handleRemoveProject = async (id: string) => {
    const confirmed = confirm(
      'Remove this project from Nexus?\n\n' +
        'Your project files are not deleted. Any agent session workspaces Nexus created are unregistered from the repository, but the branches holding their commits stay in your repo.'
    )
    if (!confirmed) return

    setConfigError(null)
    setConfigNotice(null)
    const result = await window.nexusAPI.removeProject(id)
    if (!result.ok) {
      setConfigError(result.error)
      return
    }
    if (result.value.retainedBranches.length > 0) {
      setConfigNotice(
        `Project removed. Agent work remains in your repository on: ${result.value.retainedBranches.join(', ')}. Delete these with "git branch -D" once you no longer need them.`
      )
    }
    loadData()
  }

  const handleToggleProject = async (project: WatchedProject) => {
    await window.nexusAPI.updateProject(project.id, { enabled: !project.enabled })
    loadData()
  }

  const startEditProject = (project: WatchedProject) => {
    setEditingProject(project.id)
    setEditFormData({
      name: project.name,
      notes: project.notes,
      tags: project.tags,
      color: project.color
    })
  }

  const saveEditProject = async (id: string) => {
    await window.nexusAPI.updateProject(id, editFormData)
    setEditingProject(null)
    loadData()
  }

  const handleTestConnection = async () => {
    setTestResult('Testing...')
    try {
      const res = await window.nexusAPI.testAIConnection()
      if (res.ok) {
        setTestResult(`Success! Model: ${res.value.model} (${res.value.responseMs}ms)`)
      } else {
        setTestResult(`Error: ${res.error}`)
      }
    } catch (err) {
      setTestResult(`Error: ${err instanceof Error ? err.message : String(err)}`)
    }
    setTimeout(() => setTestResult(null), 5000)
  }

  const handleTestHermesConnection = async () => {
    setHermesTestResult('Testing...')
    try {
      const res = await window.nexusAPI.testHermesConnection()
      if (res.ok) {
        setHermesTestResult(`Success! Model: ${res.value.model} (${res.value.responseMs}ms)`)
      } else {
        setHermesTestResult(`Error: ${res.error}`)
      }
    } catch (err) {
      setHermesTestResult(`Error: ${err instanceof Error ? err.message : String(err)}`)
    }
    setTimeout(() => setHermesTestResult(null), 5000)
  }

  const handleOpenHermesConfigFolder = async () => {
    const res = await window.nexusAPI.openHermesConfigFolder()
    if (!res.ok) {
      setHermesFolderResult(`Error: ${res.error}`)
      setTimeout(() => setHermesFolderResult(null), 5000)
    }
  }

  const handleProviderChange = (provider: AIProvider) => {
    if (!config) return
    let baseUrl = ''
    let defaultModel = ''
    if (provider === 'openai') {
      baseUrl = 'https://api.openai.com/v1'
      defaultModel = 'gpt-4o'
    } else if (provider === 'anthropic') {
      baseUrl = 'https://api.anthropic.com/v1'
      defaultModel = 'claude-3-5-sonnet-20240620'
    } else if (provider === 'google') {
      baseUrl = 'https://generativelanguage.googleapis.com/v1beta'
      defaultModel = 'gemini-1.5-pro'
    }

    void saveConfig({ ai: { provider, baseUrl, model: defaultModel } })
  }

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  if (!config) return <div className="nexus-settings-loading">Loading settings...</div>

  const modelOptions = getModelOptions(config.ai.provider, config.ai.baseUrl)
  const normalizedModel = normalizeModelForPreset(config.ai.model, config.ai.baseUrl)
  const hasModelPreset = modelOptions.some((option) => option.value === normalizedModel)
  const selectedModel = hasModelPreset ? normalizedModel : CUSTOM_MODEL_VALUE

  const handleModelPresetChange = (model: string) => {
    if (model === CUSTOM_MODEL_VALUE) {
      if (!hasModelPreset) return
      void saveConfig({ ai: { model: '' } })
      return
    }

    void saveConfig({ ai: { model } })
  }

  return (
    <div className="nexus-settings-container">
      <header className="nexus-settings-header">
        <h1>Settings</h1>
        {configError && <p className="nexus-settings-config-error">{configError}</p>}
        {configNotice && <p className="nexus-settings-config-notice">{configNotice}</p>}
      </header>

      <nav className="nexus-settings-tabs">
        {(
          [
            'projects',
            'ai',
            'hermes',
            'watcher',
            'harness',
            'notifications',
            'git',
            'database',
            'about'
          ] as TabId[]
        ).map((tab) => (
          <button
            key={tab}
            className={`nexus-settings-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </nav>

      <main className="nexus-settings-content">
        {activeTab === 'projects' && (
          <div className="nexus-settings-section">
            <div className="nexus-settings-section-header">
              <h2>Watched Projects</h2>
              <button className="nexus-settings-btn-primary" onClick={handleAddProject}>
                Add Project
              </button>
            </div>
            <div className="nexus-settings-project-list">
              {settingsProjects.map((p) => (
                <div key={p.id} className="nexus-settings-project-item">
                  {editingProject === p.id ? (
                    <div className="nexus-settings-project-edit">
                      <div className="nexus-settings-input-group">
                        <label>Name</label>
                        <input
                          value={editFormData.name || ''}
                          onChange={(e) =>
                            setEditFormData({ ...editFormData, name: e.target.value })
                          }
                        />
                      </div>
                      <div className="nexus-settings-input-group">
                        <label>Notes</label>
                        <textarea
                          value={editFormData.notes || ''}
                          onChange={(e) =>
                            setEditFormData({ ...editFormData, notes: e.target.value })
                          }
                        />
                      </div>
                      <div className="nexus-settings-input-group">
                        <label>Tags (comma separated)</label>
                        <input
                          value={editFormData.tags?.join(', ') || ''}
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              tags: e.target.value
                                .split(',')
                                .map((t: string) => t.trim())
                                .filter(Boolean)
                            })
                          }
                        />
                      </div>
                      <div className="nexus-settings-edit-actions">
                        <button onClick={() => saveEditProject(p.id)}>Save</button>
                        <button onClick={() => setEditingProject(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="nexus-settings-project-info">
                        <div className="nexus-settings-project-title">
                          <span
                            className="nexus-settings-dot"
                            style={{ backgroundColor: p.color || '#3b82f6' }}
                          ></span>
                          <h3>{p.name}</h3>
                          <span className="nexus-settings-path">{p.path}</span>
                        </div>
                        <div className="nexus-settings-project-tags">
                          {p.tags?.map((t: string) => (
                            <span key={t} className="nexus-settings-tag">
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="nexus-settings-project-actions">
                        <label className="nexus-settings-toggle">
                          <input
                            type="checkbox"
                            checked={p.enabled}
                            onChange={() => handleToggleProject(p)}
                          />
                          <span className="nexus-settings-slider"></span>
                        </label>
                        <button onClick={() => startEditProject(p)}>Edit</button>
                        <button
                          className="nexus-settings-btn-danger"
                          onClick={() => handleRemoveProject(p.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
              {settingsProjects.length === 0 && <p>No projects added yet.</p>}
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <div className="nexus-settings-section">
            <h2>AI Provider Settings</h2>

            <div className="nexus-settings-form-group">
              <label htmlFor="ai-send-message-on">Send message on</label>
              <select
                id="ai-send-message-on"
                value={config.ui?.sendMessageOn || 'ctrlEnter'}
                onChange={(e) =>
                  void saveConfig({
                    ui: { sendMessageOn: e.target.value as NexusConfig['ui']['sendMessageOn'] }
                  })
                }
              >
                <option value="enter">Enter (Shift+Enter for newline)</option>
                <option value="ctrlEnter">Ctrl+Enter / Cmd+Enter</option>
              </select>
              <p className="nexus-settings-help-text">
                Applies to every AI chat — the AI Assistant, Hermes Agent, and project notes chat.
              </p>
            </div>

            <div className="nexus-settings-form-group">
              <label>Provider</label>
              <select
                value={config.ai?.provider || 'openai'}
                onChange={(e) => handleProviderChange(e.target.value as AIProvider)}
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="google">Google</option>
                <option value="custom">Custom</option>
              </select>
            </div>

            <div className="nexus-settings-form-group">
              <label>API Key</label>
              <div className="nexus-settings-password-input">
                <input
                  type="password"
                  value={config.ai?.apiKey || ''}
                  onChange={(e) => void saveConfig({ ai: { apiKey: e.target.value } })}
                  placeholder="Stored securely, or use NEXUS_AI_API_KEY for dev"
                />
              </div>
              <p className="nexus-settings-help-text">
                Development override: set <code>NEXUS_AI_API_KEY</code> before launching Nexus. It
                is used in memory and never written to config.json.
              </p>
            </div>

            <div className="nexus-settings-form-group">
              <label>Base URL</label>
              <input
                type="text"
                value={config.ai?.baseUrl || ''}
                onChange={(e) => void saveConfig({ ai: { baseUrl: e.target.value } })}
                disabled={config.ai?.provider !== 'custom'}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label htmlFor="ai-model-select">Model</label>
              <select
                id="ai-model-select"
                value={selectedModel}
                onChange={(e) => handleModelPresetChange(e.target.value)}
              >
                {modelOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
                <option value={CUSTOM_MODEL_VALUE}>Custom model ID…</option>
              </select>
              {selectedModel === CUSTOM_MODEL_VALUE && (
                <input
                  id="ai-custom-model"
                  type="text"
                  value={config.ai?.model || ''}
                  onChange={(e) => void saveConfig({ ai: { model: e.target.value } })}
                  placeholder="e.g. my-provider-model"
                  aria-label="Custom model ID"
                />
              )}
              <p className="nexus-settings-help-text">
                Choose a preset or enter a custom model ID for an unlisted model.
              </p>
            </div>

            <div className="nexus-settings-form-row">
              <div className="nexus-settings-form-group">
                <label>Temperature: {config.ai?.temperature ?? 0.7}</label>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={config.ai?.temperature ?? 0.7}
                  onChange={(e) =>
                    void saveConfig({
                      ai: { temperature: parseFloat(e.target.value) }
                    })
                  }
                />
              </div>

              <div className="nexus-settings-form-group">
                <label>Max Tokens</label>
                <input
                  type="number"
                  value={config.ai?.maxTokens || 4096}
                  onChange={(e) =>
                    void saveConfig({
                      ai: { maxTokens: parseInt(e.target.value, 10) }
                    })
                  }
                />
              </div>
            </div>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Scheduled Improvement Reviews</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.ai?.improvementReviewEnabled ?? false}
                  onChange={(e) =>
                    void saveConfig({ ai: { improvementReviewEnabled: e.target.checked } })
                  }
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>
            <p className="nexus-settings-help-text">
              When on, Nexus sends each enabled project&apos;s recent activity — changed file
              paths, commit messages and authors, and planning items — to the AI provider above
              on a timer, with no further prompting. This is the only feature that contacts a
              provider on its own. Reviews you request from a project&apos;s Improvements panel
              additionally include excerpts of that project&apos;s indexed documents; scheduled
              reviews never do.
            </p>

            {config.ai?.improvementReviewEnabled && (
              <div className="nexus-settings-form-group">
                <label>
                  Review Interval:{' '}
                  {Math.round((config.ai?.improvementReviewIntervalMs ?? 900000) / 60000)} minutes
                </label>
                <input
                  type="number"
                  min={15}
                  value={Math.round((config.ai?.improvementReviewIntervalMs ?? 900000) / 60000)}
                  onChange={(e) =>
                    void saveConfig({
                      ai: {
                        improvementReviewIntervalMs:
                          Math.max(15, parseInt(e.target.value, 10) || 15) * 60000
                      }
                    })
                  }
                />
              </div>
            )}

            <div className="nexus-settings-form-group">
              <label>System Prompt</label>
              <textarea
                className="nexus-settings-textarea-large"
                value={config.ai?.systemPrompt || ''}
                onChange={(e) => void saveConfig({ ai: { systemPrompt: e.target.value } })}
                placeholder={DEFAULT_SYSTEM_PROMPT}
              />
            </div>

            <div className="nexus-settings-actions">
              <button className="nexus-settings-btn-primary" onClick={handleTestConnection}>
                Test Connection
              </button>
              {testResult && <span className="nexus-settings-test-result">{testResult}</span>}
            </div>
          </div>
        )}

        {activeTab === 'hermes' && (
          <div className="nexus-settings-section">
            <h2>Hermes Agent Settings</h2>
            <p className="nexus-settings-help-text">
              Connects to a locally-running Hermes Agent gateway (a separate NousResearch
              hermes-agent fork) via its built-in api_server platform. Nexus never embeds or
              spawns Hermes itself — start/stop it with <code>hermes gateway start</code> /{' '}
              <code>hermes gateway stop</code>.
            </p>

            <div className="nexus-settings-form-group">
              <label>Gateway Base URL</label>
              <input
                type="text"
                value={config.hermes?.baseUrl || ''}
                onChange={(e) => void saveConfig({ hermes: { baseUrl: e.target.value } })}
                placeholder="http://localhost:8642"
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>API Key</label>
              <div className="nexus-settings-password-input">
                <input
                  type="password"
                  value={config.hermes?.apiKey || ''}
                  onChange={(e) => void saveConfig({ hermes: { apiKey: e.target.value } })}
                  placeholder="Stored securely, or use NEXUS_HERMES_API_KEY for dev"
                />
              </div>
              <p className="nexus-settings-help-text">
                This is Hermes&apos;s local <code>API_SERVER_KEY</code> (set in Hermes&apos;s own{' '}
                <code>.env</code>), not your LLM provider key.
              </p>
            </div>

            <div className="nexus-settings-form-group">
              <label>Model</label>
              <input
                type="text"
                value={config.hermes?.model || ''}
                onChange={(e) => void saveConfig({ hermes: { model: e.target.value } })}
                placeholder="hermes"
              />
            </div>

            <div className="nexus-settings-actions">
              <button className="nexus-settings-btn-primary" onClick={handleTestHermesConnection}>
                Test Connection
              </button>
              {hermesTestResult && (
                <span className="nexus-settings-test-result">{hermesTestResult}</span>
              )}
              <button onClick={handleOpenHermesConfigFolder}>Open .env in Explorer</button>
              {hermesFolderResult && (
                <span className="nexus-settings-test-result">{hermesFolderResult}</span>
              )}
            </div>
          </div>
        )}

        {activeTab === 'watcher' && (
          <div className="nexus-settings-section">
            <h2>File Watcher Settings</h2>

            <div className="nexus-settings-form-group">
              <label>Global Ignore Patterns (one per line)</label>
              <textarea
                value={config.watcher?.ignorePatterns?.join('\n') || ''}
                onChange={(e) =>
                  void saveConfig({ watcher: { ignorePatterns: e.target.value.split('\n') } })
                }
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Polling Interval: {config.watcher?.pollingIntervalMs || 2000}ms</label>
              <input
                type="range"
                min="500"
                max="10000"
                step="100"
                value={config.watcher?.pollingIntervalMs || 2000}
                onChange={(e) =>
                  void saveConfig({
                    watcher: { pollingIntervalMs: parseInt(e.target.value, 10) }
                  })
                }
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Debounce Window: {config.watcher?.debounceMs || 500}ms</label>
              <input
                type="range"
                min="100"
                max="2000"
                step="100"
                value={config.watcher?.debounceMs || 500}
                onChange={(e) =>
                  void saveConfig({ watcher: { debounceMs: parseInt(e.target.value, 10) } })
                }
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Max File Size (Bytes)</label>
              <input
                type="number"
                value={config.watcher?.maxFileSize || 10485760}
                onChange={(e) =>
                  void saveConfig({ watcher: { maxFileSize: parseInt(e.target.value, 10) } })
                }
              />
            </div>
          </div>
        )}

        {activeTab === 'harness' && (
          <div className="nexus-settings-section">
            <h2>Harness Automation</h2>
            <p>
              Nexus runs the agent harness as a local HTTP API — AI agent sessions connect to it
              directly to claim tasks, lock files, and report status. This tab controls the API and
              Nexus's own coordination reporting; the harness panel on each project shows the
              connection details and live state.
            </p>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Enable Harness Monitoring</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.harness?.enabled ?? true}
                  onChange={(e) => void saveConfig({ harness: { enabled: e.target.checked } })}
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>

            <div className="nexus-settings-form-group">
              <label>Harness API Port: {config.harness?.port || 8934}</label>
              <input
                type="number"
                min={1024}
                max={65535}
                value={config.harness?.port || 8934}
                onChange={(e) => {
                  const port = parseInt(e.target.value, 10)
                  if (Number.isFinite(port)) void saveConfig({ harness: { port } })
                }}
                disabled={!config.harness?.enabled}
              />
              <p className="nexus-settings-help-text">
                Loopback-only (127.0.0.1). Changing this restarts the harness API.
              </p>
            </div>

            <div className="nexus-settings-form-group">
              <label>State Poll Interval: {config.harness?.pollIntervalMs || 10000}ms</label>
              <input
                type="range"
                min="1000"
                max="60000"
                step="1000"
                value={config.harness?.pollIntervalMs || 10000}
                onChange={(e) =>
                  void saveConfig({ harness: { pollIntervalMs: parseInt(e.target.value, 10) } })
                }
                disabled={!config.harness?.enabled}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>
                Report Interval: {Math.round((config.harness?.reportIntervalMs || 60000) / 1000)}s
              </label>
              <input
                type="range"
                min="10000"
                max="300000"
                step="10000"
                value={config.harness?.reportIntervalMs || 60000}
                onChange={(e) =>
                  void saveConfig({ harness: { reportIntervalMs: parseInt(e.target.value, 10) } })
                }
                disabled={!config.harness?.enabled}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>
                Stale Session Threshold:{' '}
                {Math.round((config.harness?.staleSessionThresholdMs || 1800000) / 60000)}m
              </label>
              <input
                type="range"
                min="300000"
                max="7200000"
                step="300000"
                value={config.harness?.staleSessionThresholdMs || 1800000}
                onChange={(e) =>
                  void saveConfig({
                    harness: { staleSessionThresholdMs: parseInt(e.target.value, 10) }
                  })
                }
                disabled={!config.harness?.enabled}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Keep Reports: {config.harness?.reportRetentionDays || 30} days</label>
              <input
                type="range"
                min="1"
                max="90"
                step="1"
                value={config.harness?.reportRetentionDays || 30}
                onChange={(e) =>
                  void saveConfig({
                    harness: { reportRetentionDays: parseInt(e.target.value, 10) }
                  })
                }
                disabled={!config.harness?.enabled}
              />
            </div>
          </div>
        )}

        {activeTab === 'notifications' && (
          <div className="nexus-settings-section">
            <h2>Notification Preferences</h2>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Enable Notifications</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.notifications?.enabled ?? true}
                  onChange={(e) =>
                    void saveConfig({ notifications: { enabled: e.target.checked } })
                  }
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Build Failures</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.notifications?.onBuildFailure ?? true}
                  onChange={(e) =>
                    void saveConfig({ notifications: { onBuildFailure: e.target.checked } })
                  }
                  disabled={!config.notifications?.enabled}
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Large Changesets</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.notifications?.onLargeChangeset ?? true}
                  onChange={(e) =>
                    void saveConfig({ notifications: { onLargeChangeset: e.target.checked } })
                  }
                  disabled={!config.notifications?.enabled}
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>

            <div className="nexus-settings-form-group">
              <label>
                Large Changeset Threshold: {config.notifications?.largeChangesetThreshold || 20}{' '}
                files
              </label>
              <input
                type="range"
                min="5"
                max="100"
                step="5"
                value={config.notifications?.largeChangesetThreshold || 20}
                onChange={(e) =>
                  void saveConfig({
                    notifications: { largeChangesetThreshold: parseInt(e.target.value, 10) }
                  })
                }
                disabled={!config.notifications?.enabled}
              />
            </div>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Agent Session Changes</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.notifications?.onAgentSessionChange ?? true}
                  onChange={(e) =>
                    void saveConfig({ notifications: { onAgentSessionChange: e.target.checked } })
                  }
                  disabled={!config.notifications?.enabled}
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>
          </div>
        )}

        {activeTab === 'git' && (
          <div className="nexus-settings-section">
            <h2>Git Integration</h2>

            <div className="nexus-settings-form-group nexus-settings-switch-group">
              <label>Enable Git Monitoring</label>
              <label className="nexus-settings-toggle">
                <input
                  type="checkbox"
                  checked={config.git?.enabled ?? true}
                  onChange={(e) => void saveConfig({ git: { enabled: e.target.checked } })}
                />
                <span className="nexus-settings-slider"></span>
              </label>
            </div>

            <div className="nexus-settings-form-group">
              <label>Poll Interval: {config.git?.pollIntervalMs || 30000}ms</label>
              <input
                type="range"
                min="5000"
                max="120000"
                step="5000"
                value={config.git?.pollIntervalMs || 30000}
                onChange={(e) =>
                  void saveConfig({
                    git: { pollIntervalMs: parseInt(e.target.value, 10) }
                  })
                }
                disabled={!config.git?.enabled}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Max Commits to Fetch: {config.git?.maxCommitsToFetch || 50}</label>
              <input
                type="range"
                min="10"
                max="200"
                step="10"
                value={config.git?.maxCommitsToFetch || 50}
                onChange={(e) =>
                  void saveConfig({
                    git: { maxCommitsToFetch: parseInt(e.target.value, 10) }
                  })
                }
                disabled={!config.git?.enabled}
              />
            </div>
          </div>
        )}

        {activeTab === 'database' && (
          <div className="nexus-settings-section">
            <h2>Database Management</h2>

            <div className="nexus-settings-stats-grid">
              <div className="nexus-settings-stat-card">
                <span className="nexus-settings-stat-label">Database Size</span>
                <span className="nexus-settings-stat-value">
                  {dbStats ? formatBytes(dbStats.sizeBytes) : '...'}
                </span>
              </div>
              <div className="nexus-settings-stat-card">
                <span className="nexus-settings-stat-label">Watch Events</span>
                <span className="nexus-settings-stat-value">{dbStats?.watchEventCount || 0}</span>
              </div>
              <div className="nexus-settings-stat-card">
                <span className="nexus-settings-stat-label">Git Events</span>
                <span className="nexus-settings-stat-value">{dbStats?.gitEventCount || 0}</span>
              </div>
              <div className="nexus-settings-stat-card">
                <span className="nexus-settings-stat-label">Conversations</span>
                <span className="nexus-settings-stat-value">{dbStats?.conversationCount || 0}</span>
              </div>
            </div>

            <div className="nexus-settings-db-actions">
              <button
                className="nexus-settings-btn-danger"
                onClick={async () => {
                  if (confirm('Are you sure you want to prune events older than 30 days?')) {
                    const res = await window.nexusAPI.pruneDatabase(30)
                    if (res.ok) {
                      alert(`Pruned ${res.value.deletedCount} events.`)
                      loadData()
                    }
                  }
                }}
              >
                Prune Older than 30 Days
              </button>
            </div>
          </div>
        )}

        {activeTab === 'about' && (
          <div className="nexus-settings-section nexus-settings-about">
            <h2>About Nexus Dashboard</h2>
            <div className="nexus-settings-about-content">
              <h3>Nexus Dashboard</h3>
              <p className="nexus-settings-version">Version 0.1.0</p>
              <p className="nexus-settings-description">
                <strong>Read-only monitoring dashboard — never modifies project files.</strong>
              </p>

              <div className="nexus-settings-stack">
                <h4>Stack</h4>
                <ul>
                  <li>Electron 43 (Context Isolated, Sandboxed)</li>
                  <li>React 19 & TypeScript 5.8</li>
                  <li>Vite 6 + electron-vite 3</li>
                  <li>Data Path: configured by the deployment environment</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>

      {pendingProjectPath && (
        <div className="nexus-settings-modal-backdrop">
          <div
            className="nexus-settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="nexus-add-project-title"
          >
            <h2 id="nexus-add-project-title">Name project</h2>
            <p className="nexus-settings-modal-path">{pendingProjectPath}</p>
            <div className="nexus-settings-form-group">
              <label htmlFor="nexus-project-name">Display name</label>
              <input
                id="nexus-project-name"
                type="text"
                value={pendingProjectName}
                onChange={(event) => setPendingProjectName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void confirmAddProject()
                  if (event.key === 'Escape') cancelAddProject()
                }}
                autoFocus
                disabled={isAddingProject}
              />
            </div>
            <div className="nexus-settings-modal-actions">
              <button
                className="nexus-settings-btn-secondary"
                onClick={cancelAddProject}
                disabled={isAddingProject}
              >
                Cancel
              </button>
              <button
                className="nexus-settings-btn-primary"
                onClick={() => void confirmAddProject()}
                disabled={isAddingProject}
              >
                {isAddingProject ? 'Adding...' : 'Add Project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
