import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import './SettingsView.css'
import type {
  RendererProject,
  RendererConfig,
  RendererConfigUpdate,
  AIProvider,
  DatabaseStats
} from '@shared/nexus-api'
import { DEFAULT_NEXUS_AI_SYSTEM_PROMPT } from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import { ProjectRemovalWizard } from './settings/ProjectRemovalWizard'
import {
  CUSTOM_MODEL_VALUE,
  getModelOptions,
  normalizeModelForPreset,
  readRefreshedModelOptions,
  writeRefreshedModelOptions
} from './settings/model-options'
import {
  AboutSettingsPanel,
  DatabaseSettingsPanel,
  GitSettingsPanel,
  HarnessSettingsPanel,
  NotificationSettingsPanel,
  WatcherSettingsPanel
} from './settings/SettingsPanels'
import { BackupsSection } from './settings/BackupsSection'
import { AppearanceSettingsPanel } from './settings/AppearanceSettingsPanel'
import { AiKeyField } from './settings/AiKeyField'
import { ProjectHarnessSettings } from './settings/ProjectHarnessSettings'
import { ModalBackdrop } from '../components/ModalBackdrop'

const SETTINGS_TABS = [
  'projects',
  'appearance',
  'ai',
  'watcher',
  'harness',
  'notifications',
  'git',
  'database',
  'about'
] as const

type TabId = (typeof SETTINGS_TABS)[number]

export function SettingsView() {
  const { projects, refreshProjects } = useNexus()
  const [searchParams] = useSearchParams()
  // ?tab= lets the command palette land directly on a settings pane instead of
  // opening Settings and leaving the user to find the tab.
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const requested = searchParams.get('tab')
    return SETTINGS_TABS.includes(requested as TabId) ? (requested as TabId) : 'projects'
  })
  const [config, setConfig] = useState<RendererConfig | null>(null)
  const [editingProject, setEditingProject] = useState<string | null>(null)
  const [editFormData, setEditFormData] = useState<Partial<RendererProject>>({})
  const [testResult, setTestResult] = useState<string | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [configNotice, setConfigNotice] = useState<string | null>(null)
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null)
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null)
  const [pendingProjectName, setPendingProjectName] = useState('')
  const [isAddingProject, setIsAddingProject] = useState(false)
  const [isRefreshingModels, setIsRefreshingModels] = useState(false)
  const [modelRefreshStatus, setModelRefreshStatus] = useState<{
    message: string
    isError: boolean
  } | null>(null)
  // Bumped after the stored list changes so the picker re-reads it.
  const [, setModelListVersion] = useState(0)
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

  const saveConfig = (updates: RendererConfigUpdate) => {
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

  // Removal is a guided dialog, not a confirm() box: it has to show what
  // Nexus holds, offer the agent commits and records a way out first, and
  // only then delete. See ProjectRemovalWizard.
  const [removingProject, setRemovingProject] = useState<RendererProject | null>(null)

  const handleToggleProject = async (project: RendererProject) => {
    await window.nexusAPI.updateProject(project.id, { enabled: !project.enabled })
    loadData()
  }

  const startEditProject = (project: RendererProject) => {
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

  if (!config) return <div className="nexus-settings-loading">Loading settings...</div>

  const refreshedModelOptions = readRefreshedModelOptions(config.ai.provider, config.ai.baseUrl)
  const modelOptions =
    refreshedModelOptions ?? getModelOptions(config.ai.provider, config.ai.baseUrl)
  const normalizedModel = normalizeModelForPreset(config.ai.model, config.ai.baseUrl)
  const hasModelPreset = modelOptions.some((option) => option.value === normalizedModel)
  const selectedModel = hasModelPreset ? normalizedModel : CUSTOM_MODEL_VALUE

  const handleRefreshModels = async () => {
    const { provider, baseUrl } = config.ai
    setIsRefreshingModels(true)
    setModelRefreshStatus(null)
    try {
      const res = await window.nexusAPI.listAIModels()
      if (res.ok) {
        writeRefreshedModelOptions(
          provider,
          baseUrl,
          res.value.map((model) => ({ value: model.id, label: model.label }))
        )
        setModelListVersion((version) => version + 1)
        setModelRefreshStatus({ message: `Loaded ${res.value.length} models.`, isError: false })
      } else {
        setModelRefreshStatus({ message: res.error, isError: true })
      }
    } catch (error) {
      setModelRefreshStatus({
        message: error instanceof Error ? error.message : String(error),
        isError: true
      })
    } finally {
      setIsRefreshingModels(false)
    }
  }

  const handleResetModelList = () => {
    writeRefreshedModelOptions(config.ai.provider, config.ai.baseUrl, null)
    setModelListVersion((version) => version + 1)
    setModelRefreshStatus(null)
  }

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
        {SETTINGS_TABS.map((tab) => (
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
              <button className="btn btn-primary" onClick={handleAddProject}>
                Add Project…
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
                          onClick={() => setRemovingProject(p)}
                        >
                          Remove…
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
                    ui: { sendMessageOn: e.target.value as RendererConfig['ui']['sendMessageOn'] }
                  })
                }
              >
                <option value="enter">Enter (Shift+Enter for newline)</option>
                <option value="ctrlEnter">Ctrl+Enter / Cmd+Enter</option>
              </select>
              <p className="nexus-settings-help-text">
                Applies to the AI Assistant and project notes chat.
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
              <AiKeyField
                ai={config.ai}
                saveConfig={saveConfig}
                onCleared={setConfig}
                setError={setConfigError}
              />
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
              <div className="nexus-settings-model-row">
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
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isRefreshingModels}
                  onClick={() => void handleRefreshModels()}
                  title="Ask the provider which models your API key can use"
                >
                  {isRefreshingModels ? 'Refreshing…' : 'Refresh list'}
                </button>
                {refreshedModelOptions && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={handleResetModelList}
                    title="Go back to the built-in model list"
                  >
                    Use built-in list
                  </button>
                )}
              </div>
              {modelRefreshStatus && (
                <p
                  className={
                    modelRefreshStatus.isError
                      ? 'nexus-settings-config-error'
                      : 'nexus-settings-help-text'
                  }
                  role={modelRefreshStatus.isError ? 'alert' : 'status'}
                >
                  {modelRefreshStatus.message}
                </p>
              )}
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

            <div className="nexus-settings-form-group">
              <label htmlFor="ai-vision">Model can read images</label>
              <select
                id="ai-vision"
                value={config.ai?.vision ?? 'auto'}
                onChange={(e) =>
                  void saveConfig({ ai: { vision: e.target.value as 'auto' | 'on' | 'off' } })
                }
              >
                <option value="auto">Auto (send images, fall back if refused)</option>
                <option value="on">Yes</option>
                <option value="off">No</option>
              </select>
            </div>
            <p className="nexus-settings-help-text">
              Library images go to the AI provider when the model can read them. Otherwise, or if
              the provider refuses an image, Nexus sends each image&apos;s title, summary and
              caption instead and says so. Auto and Yes both send images and let the provider
              decide; choose No to always send descriptions.
            </p>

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
              When on, Nexus sends each enabled project&apos;s recent activity — changed file paths,
              commit messages and authors, and planning items — to the AI provider above on a timer,
              with no further prompting. This is the only feature that contacts a provider on its
              own. Reviews you request from a project&apos;s Improvements panel additionally include
              excerpts of that project&apos;s indexed documents; scheduled reviews never do.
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
                placeholder={DEFAULT_NEXUS_AI_SYSTEM_PROMPT}
              />
            </div>

            <div className="nexus-settings-actions">
              <button className="btn btn-primary" onClick={handleTestConnection}>
                Test Connection
              </button>
              {testResult && <span className="nexus-settings-test-result">{testResult}</span>}
            </div>
          </div>
        )}

        {activeTab === 'appearance' && <AppearanceSettingsPanel />}

        {activeTab === 'watcher' && (
          <WatcherSettingsPanel config={config} saveConfig={saveConfig} />
        )}

        {activeTab === 'harness' && (
          <>
            <HarnessSettingsPanel config={config} saveConfig={saveConfig} />
            <ProjectHarnessSettings projects={projects} refreshProjects={() => void loadData()} />
          </>
        )}

        {activeTab === 'notifications' && (
          <NotificationSettingsPanel config={config} saveConfig={saveConfig} />
        )}

        {activeTab === 'git' && <GitSettingsPanel config={config} saveConfig={saveConfig} />}

        {activeTab === 'database' && (
          <>
            <DatabaseSettingsPanel stats={dbStats} onReload={() => void loadData()} />
            <BackupsSection config={config} saveConfig={saveConfig} />
          </>
        )}

        {activeTab === 'about' && <AboutSettingsPanel />}
      </main>

      {pendingProjectPath && (
        <ModalBackdrop
          className="nexus-settings-modal-backdrop"
          onClose={cancelAddProject}
          canDismiss={!isAddingProject}
        >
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
                className="btn btn-primary"
                onClick={() => void confirmAddProject()}
                disabled={isAddingProject}
              >
                {isAddingProject ? 'Adding...' : 'Add Project'}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {removingProject && (
        <ProjectRemovalWizard
          project={removingProject}
          onClose={() => setRemovingProject(null)}
          onRemoved={(purge) => {
            setConfigNotice(
              `${removingProject.name} removed. ` +
                `${purge.deletedRows.reduce((sum, entry) => sum + entry.rows, 0)} record(s) and ` +
                `${purge.removedPaths.length} Nexus folder(s) deleted. Your project files were not touched.`
            )
            loadData()
          }}
        />
      )}
    </div>
  )
}
