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

  it('persists the editable agent conversation report prompt', () => {
    const store = new ConfigStore(configFilePath)
    const prompt = 'Write the report as a short checklist.'

    store.update({ ai: { agentConversationReportPrompt: prompt } })

    const reloadedStore = new ConfigStore(configFilePath)
    expect(reloadedStore.get().ai.agentConversationReportPrompt).toBe(prompt)
  })

  it('migrates the previous evidence-marker suffix out of the system prompt', () => {
    fs.writeFileSync(
      configFilePath,
      JSON.stringify({
        ai: {
          agentConversationReportPrompt:
            'My report instructions.\n\nImported conversations:\n{{IMPORTED_CONVERSATIONS}}'
        }
      })
    )

    const store = new ConfigStore(configFilePath)

    expect(store.get().ai.agentConversationReportPrompt).toBe('My report instructions.')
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

  it('normalizes a project path before storing it', () => {
    const store = new ConfigStore(configFilePath)
    const testProjectPath = path.join(tempDir, 'tidy-project')
    fs.mkdirSync(testProjectPath)

    const project = store.addProject(path.join(testProjectPath, 'src', '..', '.'), 'Tidy')

    // Path validation elsewhere compares against this stored string, so it
    // has to be the resolved form rather than whatever shape came in.
    expect(project.path).toBe(path.resolve(testProjectPath))
  })

  it('rejects a file as a project path', () => {
    const store = new ConfigStore(configFilePath)
    const filePath = path.join(tempDir, 'a-file.txt')
    fs.writeFileSync(filePath, 'not a project')

    expect(() => store.addProject(filePath, 'File')).toThrow(/not a directory/)
  })

  it('rejects the same folder twice', () => {
    const store = new ConfigStore(configFilePath)
    const testProjectPath = path.join(tempDir, 'my-project')
    fs.mkdirSync(testProjectPath)
    store.addProject(testProjectPath, 'My Project')

    expect(() => store.addProject(testProjectPath, 'My Project Again')).toThrow(
      /already being watched as "My Project"/
    )
    expect(store.getProjects()).toHaveLength(1)
  })

  it('rejects a folder nested inside an existing project', () => {
    const store = new ConfigStore(configFilePath)
    const parentPath = path.join(tempDir, 'parent')
    const childPath = path.join(parentPath, 'packages', 'child')
    fs.mkdirSync(childPath, { recursive: true })
    store.addProject(parentPath, 'Parent')

    expect(() => store.addProject(childPath, 'Child')).toThrow(/is inside "Parent"/)
    expect(store.getProjects()).toHaveLength(1)
  })

  it('rejects a folder that contains an existing project', () => {
    const store = new ConfigStore(configFilePath)
    const parentPath = path.join(tempDir, 'parent')
    const childPath = path.join(parentPath, 'packages', 'child')
    fs.mkdirSync(childPath, { recursive: true })
    store.addProject(childPath, 'Child')

    expect(() => store.addProject(parentPath, 'Parent')).toThrow(/contains "Child"/)
    expect(store.getProjects()).toHaveLength(1)
  })

  it('allows sibling folders that merely share a name prefix', () => {
    const store = new ConfigStore(configFilePath)
    const first = path.join(tempDir, 'app')
    const second = path.join(tempDir, 'app-tools')
    fs.mkdirSync(first)
    fs.mkdirSync(second)

    store.addProject(first, 'App')
    store.addProject(second, 'App Tools')

    expect(store.getProjects()).toHaveLength(2)
  })

  it('throws error when updating non-existent project id', () => {
    const store = new ConfigStore(configFilePath)
    expect(() => store.updateProject('unknown-id', { notes: 'test' })).toThrow(
      /Project with ID unknown-id not found/
    )
  })

  it('persists validated agent commit rules with a project', () => {
    const store = new ConfigStore(configFilePath)
    const projectPath = path.join(tempDir, 'commit-policy-project')
    fs.mkdirSync(projectPath)
    const project = store.addProject(projectPath, 'Commit policy project')

    store.updateProject(project.id, {
      harnessCommitRules: [
        {
          id: 'no-secrets',
          enabled: true,
          kind: 'forbid-content',
          pathPattern: 'src/**',
          contentPattern: 'API_KEY\\s*=',
          errorMessage: 'Remove credentials from staged source files.'
        }
      ]
    })

    const reloaded = new ConfigStore(configFilePath)
    expect(reloaded.getProjects()[0].harnessCommitRules).toEqual([
      expect.objectContaining({ id: 'no-secrets', kind: 'forbid-content' })
    ])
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
