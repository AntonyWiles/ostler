import { defineConfig } from '@playwright/test'
import baseConfig from './playwright.config'

// `npm run ui:screenshots`: the UI audit is a screenshot tool, not a test, so the default
// Playwright run ignores it and only this config runs it.
export default defineConfig({
  ...baseConfig,
  testIgnore: [],
  testMatch: 'uiaudit.spec.ts'
})
