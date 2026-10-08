// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StatusBar } from '@renderer/components/StatusBar'
import { type WatcherStatus } from '@shared/nexus-api'
import { installNexusApi, RENDERER_DEFAULT_CONFIG } from '../fixtures/nexus-api'

const watcherStatus: WatcherStatus = {
  running: true,
  projects: [
    { projectId: 'p1', watching: true, eventCount: 12, lastEvent: Date.now(), error: null },
    { projectId: 'p2', watching: false, eventCount: 0, lastEvent: null, error: 'ENOENT' }
  ]
}

vi.mock('@renderer/context/NexusContext', () => ({
  useNexus: () => ({
    projects: [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Beta' }
    ],
    watcherStatus
  })
}))

function stubApi(overrides: { sizeBytes?: number; apiKey?: string; model?: string } = {}) {
  installNexusApi({
    getDatabaseStats: async () => ({
      ok: true,
      value: {
        sizeBytes: overrides.sizeBytes ?? 5 * 1024 * 1024,
        watchEventCount: 100,
        gitEventCount: 20,
        harnessEventCount: 3,
        conversationCount: 1,
        oldestEvent: null
      }
    }),
    getConfig: async () => ({
      ok: true,
      value: {
        ...RENDERER_DEFAULT_CONFIG,
        ai: {
          ...RENDERER_DEFAULT_CONFIG.ai,
          provider: 'openai',
          hasApiKey: (overrides.apiKey ?? 'sk-test') !== '',
          model: overrides.model ?? 'gpt-4o'
        }
      }
    }),
    getAIHaltState: async () => ({ ok: true, value: { halted: false } })
  })
}

describe('StatusBar', () => {
  beforeEach(() => stubApi())

  it('reports the real database size rather than a fixed string', async () => {
    stubApi({ sizeBytes: 2_411_724 })
    render(<StatusBar />)
    await waitFor(() => expect(screen.getByText('DB: 2.3 MB')).toBeTruthy())
  })

  it('says the AI provider is unconfigured when no key is set', async () => {
    stubApi({ apiKey: '' })
    render(<StatusBar />)
    await waitFor(() => expect(screen.getByText('AI: not configured')).toBeTruthy())
  })

  it('names the configured model when there is one', async () => {
    stubApi({ model: 'gpt-4.1-mini' })
    render(<StatusBar />)
    await waitFor(() => expect(screen.getByText('AI: gpt-4.1-mini')).toBeTruthy())
  })

  it('counts only the projects actually being watched', async () => {
    render(<StatusBar />)
    await waitFor(() => expect(screen.getByText('1/2 watched')).toBeTruthy())
  })

  it('surfaces watcher errors that were previously invisible', async () => {
    render(<StatusBar />)
    const alert = await screen.findByText(/1 watcher error/)
    expect(alert.getAttribute('title')).toContain('ENOENT')
  })
})
