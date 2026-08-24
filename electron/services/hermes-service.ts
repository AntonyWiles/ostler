import { BrowserWindow } from 'electron'
import type { HermesMessage, HermesStreamChunk, HermesStatus, NexusConfig } from '@shared/nexus-api'
import { OpenAICompatibleProvider } from './ai-provider'
import { getRuntimeHermesApiKey } from './runtime-credentials'
import { IPC_CHANNELS } from '@shared/nexus-api'

/**
 * Client for a locally-running Hermes Agent gateway (a separate NousResearch
 * hermes-agent fork, not vendored into this repo). Talks only to its
 * built-in OpenAI-compatible api_server platform over HTTP/SSE — Nexus never
 * spawns or embeds the Hermes process itself, since it already runs as its
 * own persistent, service-managed gateway alongside Telegram/A2A.
 */
export class HermesService {
  constructor(
    private getConfig: () => NexusConfig,
    private mainWindow: BrowserWindow | null
  ) {}

  public setMainWindow(win: BrowserWindow | null): void {
    this.mainWindow = win
  }

  private requireCredentials(): { baseUrl: string; apiKey: string; model: string } {
    const config = this.getConfig()
    const apiKey = getRuntimeHermesApiKey(config)
    if (!apiKey) {
      throw new Error(
        'Hermes API key not configured. Set it in Settings, or NEXUS_HERMES_API_KEY for dev.'
      )
    }
    const baseUrl = (config.hermes.baseUrl || 'http://localhost:8642').trim().replace(/\/+$/, '')
    return { baseUrl, apiKey, model: config.hermes.model || 'hermes' }
  }

  async sendMessage(messages: HermesMessage[]): Promise<void> {
    try {
      const { baseUrl, apiKey, model } = this.requireCredentials()
      const provider = new OpenAICompatibleProvider(`${baseUrl}/v1`, apiKey, 'Hermes')

      const stream = provider.chat(
        messages.map((m) => ({ role: m.role, content: m.content })),
        { model, maxTokens: 4096, temperature: 0.7, stream: true }
      )

      for await (const chunk of stream) {
        const streamChunk: HermesStreamChunk = { content: chunk, done: false }
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send(IPC_CHANNELS.ON_HERMES_STREAM_CHUNK, streamChunk)
        }
      }

      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.ON_HERMES_STREAM_CHUNK, {
          content: '',
          done: true
        })
      }
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error)
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.ON_HERMES_STREAM_CHUNK, {
          content: `\n\n**Error:** ${errMessage}`,
          done: true
        })
      }
      throw error
    }
  }

  async getStatus(): Promise<HermesStatus> {
    const config = this.getConfig()
    const baseUrl = (config.hermes.baseUrl || 'http://localhost:8642').trim().replace(/\/+$/, '')
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) })
      if (!res.ok) {
        return { reachable: false, error: `HTTP ${res.status}` }
      }
      const body = (await res.json()) as { version?: string }
      return { reachable: true, model: config.hermes.model, version: body.version }
    } catch (error) {
      return { reachable: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async testConnection(): Promise<{ model: string; responseMs: number }> {
    const { baseUrl, apiKey, model } = this.requireCredentials()
    const provider = new OpenAICompatibleProvider(`${baseUrl}/v1`, apiKey, 'Hermes')
    return provider.testConnection(model)
  }
}
