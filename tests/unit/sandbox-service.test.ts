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
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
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
      // By full path: a bare `whoami` can resolve to Git for Windows' msys copy
      // when its usr/bin is on PATH, and that one crashes at Low integrity.
      [
        '/d',
        '/c',
        `${path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe')} /groups`
      ],
      slot,
      { outputPath: resultPath }
    )
    expect(pid).toBeGreaterThan(0)

    // Under a full parallel test run the child can take seconds to start, and
    // a partly written file is not an answer, so wait for the line itself.
    const lowLabel = /Mandatory Label\\Low Mandatory Level/i
    const readResult = () => (fs.existsSync(resultPath) ? fs.readFileSync(resultPath, 'utf8') : '')
    for (let attempt = 0; attempt < 300 && !lowLabel.test(readResult()); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(readResult()).toMatch(lowLabel)
  }, 20_000)
})
