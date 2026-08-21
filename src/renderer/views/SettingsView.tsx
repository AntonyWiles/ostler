import React, { useState, useEffect, useCallback } from 'react'
import './SettingsView.css'
import type { WatchedProject, NexusConfig, AIProvider, DatabaseStats } from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'

const DEFAULT_SYSTEM_PROMPT = `You are Nexus, an AI assistant for project management and monitoring. You have read-only access to project metadata — you can see file changes, Git history, agent sessions, and project health. You help the user understand what's happening across their projects, identify issues, and provide insights. You NEVER suggest modifying project files directly. You are an observer and advisor only.`

type TabId = 'projects' | 'ai' | 'watcher' | 'notifications' | 'git' | 'database' | 'about'

export function SettingsView() {
  const { projects, refreshProjects } = useNexus()
  const [activeTab, setActiveTab] = useState<TabId>('projects')
  const [config, setConfig] = useState<NexusConfig | null>(null)
  const [editingProject, setEditingProject] = useState<string | null>(null)
  const [editFormData, setEditFormData] = useState<Partial<WatchedProject>>({})
  const [testResult, setTestResult] = useState<string | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null)
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null)
  const [pendingProjectName, setPendingProjectName] = useState('')
  const [isAddingProject, setIsAddingProject] = useState(false)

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

  const saveConfig = async (newConfig: NexusConfig) => {
    setConfigError(null)
    const result = await window.nexusAPI.updateConfig(newConfig)
    if (result.ok) {
      setConfig(result.value)
    } else {
      setConfigError(result.error)
    }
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
    if (confirm('Are you sure you want to remove this project? This will not delete any files.')) {
      await window.nexusAPI.removeProject(id)
      loadData()
    }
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

    saveConfig({
      ...config,
      ai: { ...config.ai, provider, baseUrl, model: defaultModel }
    })
  }

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  if (!config) return <div className="nexus-settings-loading">Loading settings...</div>

  return (
    <div className="nexus-settings-container">
      <header className="nexus-settings-header">
        <h1>Settings</h1>
        {configError && <p className="nexus-settings-config-error">{configError}</p>}
      </header>

      <nav className="nexus-settings-tabs">
        {(
          ['projects', 'ai', 'watcher', 'notifications', 'git', 'database', 'about'] as TabId[]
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
              {projects.map((p) => (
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
              {projects.length === 0 && <p>No projects added yet.</p>}
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <div className="nexus-settings-section">
            <h2>AI Provider Settings</h2>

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
                  onChange={(e) =>
                    saveConfig({ ...config, ai: { ...config.ai, apiKey: e.target.value } })
                  }
                  placeholder="Enter API Key (Encrypted via safeStorage)"
                />
              </div>
            </div>

            <div className="nexus-settings-form-group">
              <label>Base URL</label>
              <input
                type="text"
                value={config.ai?.baseUrl || ''}
                onChange={(e) =>
                  saveConfig({ ...config, ai: { ...config.ai, baseUrl: e.target.value } })
                }
                disabled={config.ai?.provider !== 'custom'}
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Model</label>
              <input
                type="text"
                value={config.ai?.model || ''}
                onChange={(e) =>
                  saveConfig({ ...config, ai: { ...config.ai, model: e.target.value } })
                }
                placeholder="e.g. gpt-4o"
              />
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
                    saveConfig({
                      ...config,
                      ai: { ...config.ai, temperature: parseFloat(e.target.value) }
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
                    saveConfig({
                      ...config,
                      ai: { ...config.ai, maxTokens: parseInt(e.target.value, 10) }
                    })
                  }
                />
              </div>
            </div>

            <div className="nexus-settings-form-group">
              <label>System Prompt</label>
              <textarea
                className="nexus-settings-textarea-large"
                value={config.ai?.systemPrompt || ''}
                onChange={(e) =>
                  saveConfig({ ...config, ai: { ...config.ai, systemPrompt: e.target.value } })
                }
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

        {activeTab === 'watcher' && (
          <div className="nexus-settings-section">
            <h2>File Watcher Settings</h2>

            <div className="nexus-settings-form-group">
              <label>Global Ignore Patterns (one per line)</label>
              <textarea
                value={config.watcher?.ignorePatterns?.join('\n') || ''}
                onChange={(e) =>
                  saveConfig({
                    ...config,
                    watcher: { ...config.watcher, ignorePatterns: e.target.value.split('\n') }
                  })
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
                  saveConfig({
                    ...config,
                    watcher: {
                      ...config.watcher,
                      pollingIntervalMs: parseInt(e.target.value, 10)
                    }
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
                  saveConfig({
                    ...config,
                    watcher: { ...config.watcher, debounceMs: parseInt(e.target.value, 10) }
                  })
                }
              />
            </div>

            <div className="nexus-settings-form-group">
              <label>Max File Size (Bytes)</label>
              <input
                type="number"
                value={config.watcher?.maxFileSize || 10485760}
                onChange={(e) =>
                  saveConfig({
                    ...config,
                    watcher: { ...config.watcher, maxFileSize: parseInt(e.target.value, 10) }
                  })
                }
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
                    saveConfig({
                      ...config,
                      notifications: { ...config.notifications, enabled: e.target.checked }
                    })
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
                    saveConfig({
                      ...config,
                      notifications: {
                        ...config.notifications,
                        onBuildFailure: e.target.checked
                      }
                    })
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
                    saveConfig({
                      ...config,
                      notifications: {
                        ...config.notifications,
                        onLargeChangeset: e.target.checked
                      }
                    })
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
                  saveConfig({
                    ...config,
                    notifications: {
                      ...config.notifications,
                      largeChangesetThreshold: parseInt(e.target.value, 10)
                    }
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
                    saveConfig({
                      ...config,
                      notifications: {
                        ...config.notifications,
                        onAgentSessionChange: e.target.checked
                      }
                    })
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
                  onChange={(e) =>
                    saveConfig({ ...config, git: { ...config.git, enabled: e.target.checked } })
                  }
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
                  saveConfig({
                    ...config,
                    git: { ...config.git, pollIntervalMs: parseInt(e.target.value, 10) }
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
                  saveConfig({
                    ...config,
                    git: { ...config.git, maxCommitsToFetch: parseInt(e.target.value, 10) }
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
