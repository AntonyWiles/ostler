import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { spawnSync } from 'child_process'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { applyLocale } from '@shared/i18n'

// Make every test independent of the machine it runs on. Lists, dates and
// numbers follow the OS locale, so pin the one the expectations were written
// in (en-US adds an Oxford comma).
applyLocale({ language: 'en', formatLocale: 'en-NZ' })

// Git refuses to commit without an identity, which a CI runner doesn't have.
// Give it a global one only then: GIT_AUTHOR_* would override the identities
// tests set in their own repositories.
if (spawnSync('git', ['config', 'user.email'], { encoding: 'utf8' }).stdout.trim() === '') {
  const config = join(mkdtempSync(join(tmpdir(), 'nexus-git-')), 'gitconfig')
  writeFileSync(config, '[user]\n\tname = Nexus Tests\n\temail = tests@nexus.invalid\n')
  process.env.GIT_CONFIG_GLOBAL = config
}

afterEach(() => {
  cleanup()
})
