import { defineConfig } from '@playwright/test'
import baseConfig from './playwright.config'

// `npm run docs:screenshots`: the README's pictures, a screenshot tool rather than a test, so the
// default Playwright run ignores it and only this config runs it.
export default defineConfig({
  ...baseConfig,
  testIgnore: [],
  testMatch: 'readability-shots.spec.ts'
})
