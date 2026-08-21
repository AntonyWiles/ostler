import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { ConfigStore } from '../../electron/config-store'
import { DEFAULT_CONFIG } from '../../src/shared/nexus-api'
import { isEncryptionAvailable } from '../../electron/safe-storage'

describe('config-store.ts', () => {
  let tempDir: string
  let configFilePath: string

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-config-'))
    configFilePath = path.join(tempDir, 'config.json')
  })

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Ignore cleanup error
    }
  })

  it('creates default config file when path does not exist', () => {
    const store = new ConfigStore(configFilePath)
    const config = store.get()

    expect(fs.existsSync(configFilePath)).toBe(true)
    expect(config.watcher.debounceMs).toBe(DEFAULT_CONFIG.watcher.debounceMs)
    expect(config.projects).toEqual([])
  })

  it('updates configuration and persists to disk', () => {
    const store = new ConfigStore(configFilePath)
    store.update({
      ui: {
        theme: 'light',
        sidebarWidth: 300,
        refreshIntervalMs: 1000,
        timelineMaxEvents: 5000
      }
    })

    const updated = store.get()
    expect(updated.ui.theme).toBe('light')
    expect(updated.ui.sidebarWidth).toBe(300)

    // Verify reloaded from disk
    const reloadedStore = new ConfigStore(configFilePath)
    expect(reloadedStore.get().ui.theme).toBe('light')
  })

  it('merges nested updates without replacing unrelated AI settings', () => {
    const store = new ConfigStore(configFilePath)

    store.update({ ai: { baseUrl: 'https://example.test/v1' } })

    expect(store.get().ai.baseUrl).toBe('https://example.test/v1')
    expect(store.get().ai.model).toBe(DEFAULT_CONFIG.ai.model)
    expect(store.get().ai.apiKey).toBe(DEFAULT_CONFIG.ai.apiKey)
  })

  it('adds, retrieves, updates, and removes watched projects', () => {
    const store = new ConfigStore(configFilePath)
    const testProjectPath = path.join(tempDir, 'my-project')
    fs.mkdirSync(testProjectPath)

    // Add project
    const project = store.addProject(testProjectPath, 'My Project')
    expect(project.id).toBeDefined()
    expect(project.name).toBe('My Project')
    expect(project.path).toBe(testProjectPath)
    expect(store.getProjects().length).toBe(1)

    // Update project
    store.updateProject(project.id, { notes: 'Updated notes', enabled: false })
    const updatedProject = store.getProjects().find((p) => p.id === project.id)
    expect(updatedProject?.notes).toBe('Updated notes')
    expect(updatedProject?.enabled).toBe(false)

    // Remove project
    store.removeProject(project.id)
    expect(store.getProjects().length).toBe(0)
  })

  it('throws error when adding non-existent project path', () => {
    const store = new ConfigStore(configFilePath)
    const invalidPath = path.join(tempDir, 'does-not-exist')

    expect(() => store.addProject(invalidPath, 'Invalid')).toThrow(/Project path does not exist/)
  })

  it('throws error when updating non-existent project id', () => {
    const store = new ConfigStore(configFilePath)
    expect(() => store.updateProject('unknown-id', { notes: 'test' })).toThrow(
      /Project with ID unknown-id not found/
    )
  })

  it('does not mutate or persist an API key when secure storage is unavailable', () => {
    if (isEncryptionAvailable()) return
    const store = new ConfigStore(configFilePath)
    const rawKey = 'sk-test-secret-key-12345'

    expect(() =>
      store.update({
        ai: { ...store.get().ai, apiKey: rawKey }
      })
    ).toThrow(/Secure credential storage is unavailable/)
    expect(store.get().ai.apiKey).toBe('')
    expect(fs.readFileSync(configFilePath, 'utf8')).not.toContain(rawKey)
  })
})
