import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  isSandboxSupported,
  labelPathLowIntegrity,
  isPathLowIntegrity,
  launchUnderSlotIdentity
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

  it('launches a headless child at Low integrity', async () => {
    const slot = path.join(tempDir, 'slot')
    const resultPath = path.join(slot, 'groups.txt')
    fs.mkdirSync(slot)
    await labelPathLowIntegrity(slot)

    const { pid } = await launchUnderSlotIdentity(
      process.env.ComSpec ?? 'cmd.exe',
      ['/d', '/c', 'whoami /groups'],
      slot,
      { outputPath: resultPath }
    )
    expect(pid).toBeGreaterThan(0)

    for (
      let attempt = 0;
      attempt < 40 && (!fs.existsSync(resultPath) || fs.statSync(resultPath).size === 0);
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(fs.readFileSync(resultPath, 'utf8')).toMatch(/Mandatory Label\\Low Mandatory Level/i)
  })
})

describe.skipIf(process.platform === 'win32')('sandbox-service.ts (non-Windows)', () => {
  it('reports non-Windows as unsupported and labeling is a no-op', async () => {
    expect(isSandboxSupported).toBe(false)
    await expect(labelPathLowIntegrity('/tmp/whatever')).resolves.toBeUndefined()
    await expect(launchUnderSlotIdentity('/bin/true', [], '/tmp')).rejects.toThrow('Windows')
  })
})
