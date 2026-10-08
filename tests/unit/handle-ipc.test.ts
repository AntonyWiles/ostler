import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
      handlers.set(channel, handler)
  }
}))

const { handleIpc, ipcErrorMessage } = await import('../../electron/ipc/handle-ipc')
const { createRendererErrorGate } = await import('../../electron/ipc/diagnostics-handlers')

describe('handleIpc', () => {
  beforeEach(() => {
    handlers.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('returns the value of a handler that succeeds', async () => {
    handleIpc('test:ok', () => 42)
    expect(await handlers.get('test:ok')!({})).toEqual({ ok: true, value: 42 })
  })

  it('returns the error message alone, without an "Error: " prefix or stack', async () => {
    handleIpc('test:fail', () => {
      throw new Error('Project not found')
    })
    expect(await handlers.get('test:fail')!({})).toEqual({ ok: false, error: 'Project not found' })
  })

  it('renders thrown values that are not errors', () => {
    expect(ipcErrorMessage('plain text')).toBe('plain text')
    expect(ipcErrorMessage(new TypeError(''))).toBe('TypeError')
  })
})

describe('renderer error rate limit', () => {
  it('admits a burst up to the limit, then reports what it dropped', () => {
    let time = 0
    const gate = createRendererErrorGate(2, 1000, () => time)
    expect(gate.admit()).toEqual({ ok: true, dropped: 0 })
    expect(gate.admit()).toEqual({ ok: true, dropped: 0 })
    expect(gate.admit().ok).toBe(false)
    expect(gate.admit().ok).toBe(false)
    time = 1000
    expect(gate.admit()).toEqual({ ok: true, dropped: 2 })
  })
})
