import { defineConfig } from '@playwright/test'
import * as path from 'path'

// The README's pictures and the social preview, a screenshot tool kept out of the public
// repository. Stop a running Ostler first, then from the repository root:
//   npm run build && npm run rebuild:native && npx playwright test -c tools/readme-shots/playwright.config.ts
export default defineConfig({
  testDir: __dirname,
  testMatch: 'readme-shots.spec.ts',
  globalSetup: path.resolve(__dirname, '../../tests/global-setup.ts'),
  timeout: 30_000,
  fullyParallel: false,
  reporter: 'list'
})
