import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createRequire } from 'module'
import { DEFAULT_CONFIG, type NexusAPI, type WatchedProject } from '../../src/shared/nexus-api'

const moduleRequire = createRequire(__filename)
const root = path.resolve(__dirname, '../..')

let app: ElectronApplication
let window: Page
let dataDir: string
let projectDir: string | null = null

async function launchApp(project?: WatchedProject) {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-'))
  if (project) {
    fs.writeFileSync(
      path.join(dataDir, 'config.json'),
      JSON.stringify({ ...DEFAULT_CONFIG, projects: [project] }, null, 2)
    )
  }
  app = await electron.launch({
    executablePath: moduleRequire('electron') as string,
    args: ['--no-sandbox', root],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXUS_USER_DATA: dataDir,
      ELECTRON_DISABLE_GPU: '1'
    }
  })
  window = await app.firstWindow()
  await window.waitForLoadState('domcontentloaded')
}

test.afterEach(async () => {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
  if (projectDir) fs.rmSync(projectDir, { recursive: true, force: true })
  projectDir = null
})

test('opens the dashboard and navigates to AI settings', async () => {
  await launchApp()
  await expect(window.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await expect(
    window.getByText('No projects monitored yet. Add one from the Settings.')
  ).toBeVisible()

  await window.getByRole('link', { name: 'Settings' }).click()
  await expect(window.getByRole('heading', { name: 'Settings' })).toBeVisible()

  await window.getByRole('button', { name: 'Ai' }).click()
  await expect(window.getByRole('heading', { name: 'AI Provider Settings' })).toBeVisible()
})

test('offers model presets and saves the selected model', async () => {
  await launchApp()
  await window.getByRole('link', { name: 'Settings' }).click()
  await window.getByRole('button', { name: 'Ai' }).click()

  const modelSelect = window.getByLabel('Model')
  await expect(modelSelect.locator('option')).toContainText(['GPT-4o', 'GPT-4.1 mini'])
  await modelSelect.selectOption('gpt-4.1-mini')

  await expect
    .poll(async () => {
      const result = await window.evaluate(async () => {
        const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
        const configResult = await api.getConfig()
        return configResult.ok ? configResult.value.ai.model : null
      })
      return result
    })
    .toBe('gpt-4.1-mini')
})

test('starts a managed harness session and creates a task', async () => {
  projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-project-'))
  fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(projectDir, 'src', 'index.ts'), 'export const value = 1\n')
  const project: WatchedProject = {
    id: 'e2e-project',
    name: 'E2E project',
    path: projectDir,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: Date.now(),
    lastActivity: null
  }
  await launchApp(project)

  await window.getByRole('link', { name: 'E2E project' }).click()
  await expect(window.getByRole('heading', { name: 'Nexus Harness' })).toBeVisible()

  await window.getByPlaceholder('Session title').fill('E2E session')
  await window.getByRole('button', { name: 'Start session' }).click()
  await expect(window.getByText('E2E session')).toBeVisible()

  await window.getByRole('button', { name: 'Use session' }).click()
  await window.getByPlaceholder('New task').fill('E2E task')
  await window.getByRole('button', { name: 'Add task' }).click()
  await expect(window.getByText('E2E task')).toBeVisible()
})

test('adds a selected project to the shared dashboard state', async () => {
  projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-selected-project-'))
  await launchApp()

  const browseMockInstalled = await app.evaluate(({ dialog }, selectedPath) => {
    const browseMock = async () => ({ canceled: false, filePaths: [selectedPath] })
    Object.defineProperty(dialog, 'showOpenDialog', {
      configurable: true,
      value: browseMock
    })
    return dialog.showOpenDialog === browseMock
  }, projectDir)
  expect(browseMockInstalled).toBe(true)

  await window.getByRole('link', { name: 'Settings' }).click()

  await window.getByRole('button', { name: 'Add Project' }).click()

  const addProjectDialog = window.getByRole('dialog', { name: 'Name project' })
  await expect(addProjectDialog).toBeVisible()
  await addProjectDialog.getByLabel('Display name').fill('Selected project')
  await addProjectDialog.getByRole('button', { name: 'Add Project' }).click()
  await expect(window.getByRole('heading', { name: 'Selected project' })).toBeVisible()

  await window.getByRole('link', { name: 'Dashboard' }).click()
  await expect(window.getByRole('link', { name: 'Selected project' })).toBeVisible()
  await expect(window.getByRole('heading', { name: 'Selected project' })).toBeVisible()
})

test('preserves the API key while changing another AI setting', async () => {
  await launchApp()
  await window.getByRole('link', { name: 'Settings' }).click()
  await window.getByRole('button', { name: 'Ai' }).click()

  const readApiKey = () =>
    window.evaluate(async () => {
      const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
      const result = await api.getConfig()
      return result.ok ? result.value.ai.apiKey : null
    })

  await window.locator('input[type="password"]').fill('temporary-test-key')
  await expect.poll(readApiKey).toBe('temporary-test-key')

  await window.locator('select').first().selectOption('custom')
  await window.locator('input[type="text"]').first().fill('https://example.test/v1')
  await expect.poll(readApiKey).toBe('temporary-test-key')
})
