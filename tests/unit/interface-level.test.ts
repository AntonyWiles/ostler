import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONFIG_MIGRATIONS, ConfigStore } from '../../electron/config-store'
import {
  FEATURE_LEVELS,
  INTERFACE_LEVELS,
  NEW_INSTALL_LEVEL,
  isBelow,
  isInterfaceLevel,
  isShownAt,
  levelOf,
  nextLevel,
  normalizeInterfaceLevel
} from '../../src/shared/interface-level'

describe('the interface-level rule', () => {
  it('orders the levels smallest first', () => {
    expect(INTERFACE_LEVELS).toEqual(['essentials', 'standard', 'everything'])
    expect(nextLevel('essentials')).toBe('standard')
    expect(nextLevel('standard')).toBe('everything')
    expect(nextLevel('everything')).toBeNull()
    expect(isBelow('essentials', 'everything')).toBe(true)
    expect(isBelow('everything', 'standard')).toBe(false)
  })

  it('offers a feature at its own level and above', () => {
    expect(levelOf('view:timeline')).toBe('standard')
    expect(isShownAt('essentials', 'view:timeline')).toBe(false)
    expect(isShownAt('standard', 'view:timeline')).toBe(true)
    expect(isShownAt('everything', 'view:timeline')).toBe(true)
    expect(isShownAt('standard', 'view:costs')).toBe(false)
    expect(isShownAt('everything', 'view:costs')).toBe(true)
    expect(isShownAt('essentials', 'view:board')).toBe(true)
  })

  it('always shows a feature that is in use', () => {
    expect(isShownAt('essentials', 'task:dependencies', true)).toBe(true)
    expect(isShownAt('essentials', 'view:costs', true)).toBe(true)
  })

  it('offers an unlisted feature everywhere', () => {
    expect(levelOf('something:new')).toBe('essentials')
    expect(isShownAt('essentials', 'something:new')).toBe(true)
  })

  it('shows everything at Everything', () => {
    for (const feature of Object.keys(FEATURE_LEVELS))
      expect(isShownAt('everything', feature)).toBe(true)
  })

  it('reads an unknown or damaged value as Everything, never hiding by accident', () => {
    expect(isInterfaceLevel('standard')).toBe(true)
    expect(isInterfaceLevel('advanced')).toBe(false)
    expect(normalizeInterfaceLevel('standard')).toBe('standard')
    expect(normalizeInterfaceLevel('advanced')).toBe('everything')
    expect(normalizeInterfaceLevel(undefined)).toBe('everything')
    expect(normalizeInterfaceLevel(3)).toBe('everything')
  })
})

describe('config migration 37 (interface-level)', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-interface-level-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('starts a new install on Essentials and an existing one on Everything', () => {
    const migration = CONFIG_MIGRATIONS.find((entry) => entry.version === 37)
    expect(migration?.name).toBe('interface-level')

    const fresh: Record<string, unknown> = {}
    migration?.up(fresh, { newInstall: true })
    expect(fresh.ui).toEqual({ interfaceLevel: NEW_INSTALL_LEVEL })
    expect(NEW_INSTALL_LEVEL).toBe('essentials')

    const old: Record<string, unknown> = { ui: { theme: 'dark' } }
    migration?.up(old, { newInstall: false })
    expect(old.ui).toEqual({ theme: 'dark', interfaceLevel: 'everything' })

    const kept: Record<string, unknown> = { ui: { interfaceLevel: 'standard' } }
    migration?.up(kept, { newInstall: false })
    expect(kept.ui).toEqual({ interfaceLevel: 'standard' })
  })

  it('applies through the config store, and keeps a saved level', () => {
    const fresh = new ConfigStore(path.join(dir, 'fresh.json'))
    expect(fresh.get().ui.interfaceLevel).toBe('essentials')

    fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify({ configVersion: 36, ui: {} }))
    const old = new ConfigStore(path.join(dir, 'old.json'))
    expect(old.get().ui.interfaceLevel).toBe('everything')
    expect(old.update({ ui: { interfaceLevel: 'standard' } }).ui.interfaceLevel).toBe('standard')
    // A damaged value is saved as Everything, never as something that hides.
    expect(
      old.update({ ui: { interfaceLevel: 'tiny' as unknown as 'standard' } }).ui.interfaceLevel
    ).toBe('everything')
  })

  it('never touches projects, agents or the automation API', () => {
    fs.writeFileSync(
      path.join(dir, 'busy.json'),
      JSON.stringify({
        configVersion: 36,
        ui: {},
        harness: { enabled: true },
        automationApi: { enabled: true }
      })
    )
    const store = new ConfigStore(path.join(dir, 'busy.json'))
    store.update({ ui: { interfaceLevel: 'essentials' } })
    expect(store.get().harness.enabled).toBe(true)
    expect(store.get().automationApi.enabled).toBe(true)
  })
})
