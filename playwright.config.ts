import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  // A screenshot tool, not a test: `npm run ui:screenshots` runs it.
  testIgnore: 'uiaudit.spec.ts',
  timeout: 30_000,
  fullyParallel: false,
  reporter: 'list'
})
