import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  isSandboxSupported,
  labelPathLowIntegrity,
  isPathLowIntegrity,
  launchLowIntegrityTerminal
} from '../../electron/services/sandbox-service'

// launchLowIntegrityTerminal opens a real, visible OS terminal window by
// design - it's not exercised end-to-end here to avoid popping windows
// during automated test runs. Its non-Windows guard clause is covered below;
// the Windows launch path is covered by the manual spike
// (spike/a1-low-integrity/) and by openSessionTerminal's integration test
// in harness-service.test.ts, which stops short of actually calling it.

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

  it('rejects launching a terminal outside Windows', async () => {
    await expect(launchLowIntegrityTerminal('/tmp/data', '/tmp/cwd')).rejects.toThrow(
      /only supported on Windows/
    )
  })
})
