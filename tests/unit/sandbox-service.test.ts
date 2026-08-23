import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  isSandboxSupported,
  labelPathLowIntegrity,
  isPathLowIntegrity
} from '../../electron/services/sandbox-service'

describe.skipIf(process.platform !== 'win32')('sandbox-service.ts (Windows only)', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sandbox-'))
  })

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('reports Windows as supported', () => {
    expect(isSandboxSupported).toBe(true)
  })

  it('labels a folder Low integrity and leaves siblings untouched', async () => {
    const slot = path.join(tempDir, 'slot')
    const sibling = path.join(tempDir, 'sibling')
    fs.mkdirSync(slot)
    fs.mkdirSync(sibling)

    expect(await isPathLowIntegrity(slot)).toBe(false)

    await labelPathLowIntegrity(slot)

    expect(await isPathLowIntegrity(slot)).toBe(true)
    expect(await isPathLowIntegrity(sibling)).toBe(false)
  })
})

describe.skipIf(process.platform === 'win32')('sandbox-service.ts (non-Windows)', () => {
  it('reports non-Windows as unsupported and labeling is a no-op', async () => {
    expect(isSandboxSupported).toBe(false)
    await expect(labelPathLowIntegrity('/tmp/whatever')).resolves.toBeUndefined()
  })
})
