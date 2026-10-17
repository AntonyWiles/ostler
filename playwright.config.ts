import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  // Screenshot tools, not tests: `npm run ui:screenshots` and `npm run docs:screenshots` run them.
  testIgnore: ['uiaudit.spec.ts', 'readme-shots.spec.ts'],
  // Unpacks Electron's binary once, before the workers that launch it start.
  globalSetup: './tests/global-setup.ts',
  timeout: 30_000,
  fullyParallel: false,
  reporter: 'list'
})
