import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONFIG_MIGRATIONS, ConfigStore } from '../../electron/config-store'

/** How much to show (interface levels) was removed: one layout for everyone. */
describe('config migration 40 (interface-level)', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-interface-level-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('drops a saved level and keeps the rest of ui', () => {
    const migration = CONFIG_MIGRATIONS.find((entry) => entry.version === 40)
    expect(migration?.name).toBe('interface-level')

    const saved: Record<string, unknown> = { ui: { theme: 'dark', interfaceLevel: 'essentials' } }
    migration?.up(saved, { newInstall: false })
    expect(saved.ui).toEqual({ theme: 'dark' })

    const fresh: Record<string, unknown> = {}
    migration?.up(fresh, { newInstall: true })
    expect(fresh).toEqual({})
  })

  it('applies through the config store', () => {
    fs.writeFileSync(
      path.join(dir, 'old.json'),
      JSON.stringify({ configVersion: 39, ui: { interfaceLevel: 'standard' } })
    )
    const old = new ConfigStore(path.join(dir, 'old.json'))
    expect('interfaceLevel' in old.get().ui).toBe(false)
    expect(new ConfigStore(path.join(dir, 'fresh.json')).get().ui).not.toHaveProperty(
      'interfaceLevel'
    )
  })
})
