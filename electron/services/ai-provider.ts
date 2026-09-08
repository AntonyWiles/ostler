import { randomUUID } from 'node:crypto'

import type { AIProvider } from '@shared/nexus-api'
import { logAiCall } from './ai-call-logger'

export interface AIProviderInterface {
  chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown>
  testConnection(model: string): Promise<{ model: string; responseMs: number }>
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

function normalizeProviderBaseUrl(baseUrl: string): string {
  return normalizeBaseUrl(baseUrl).replace(/\/(?:chat\/completions|responses|messages)$/i, '')
}

function providerEndpointUrl(baseUrl: string, endpoint: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  const suffix = `/${endpoint}`
  return normalized.toLowerCase().endsWith(suffix.toLowerCase())
    ? normalized
    : `${normalized}${suffix}`
}

const OPEN_CODE_GO_RESPONSES_MODELS = new Set([
  'grok-4.5',
  'gpt-5.6-luna',
  'muse-spark-1.2-contributor'
])

const OPEN_CODE_GO_MESSAGES_MODELS = new Set([
  'minimax-m3',
  'minimax-m2.7',
  'minimax-m2.5',
  'qwen3.8-max',
  'qwen3.7-max',
  'qwen3.7-plus',
  'qwen3.6-plus',
  'qwen3.5-plus'
])

const OPEN_CODE_ZEN_RESPONSES_MODELS = new Set([
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-5.5',
  'gpt-5.5-pro',
  'gpt-5.4',
  'gpt-5.4-pro',
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.3-codex',
  'gpt-5.3-codex-spark',
  'gpt-5.2',
  'gpt-5.2-codex',
  'gpt-5.1',
  'gpt-5.1-codex',
  'gpt-5.1-codex-max',
  'gpt-5.1-codex-mini',
  'gpt-5',
  'gpt-5-codex',
  'gpt-5-nano',
  'grok-4.6',
  'grok-4.5',
  'grok-build-0.1',
  'muse-spark-1.2',
  'muse-spark-1.2-contributor-free'
])

const OPEN_CODE_ZEN_MESSAGES_MODELS = new Set([
  'claude-fable-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-opus-4-6',
  'claude-opus-4-5',
  'claude-sonnet-5',
  'claude-sonnet-4-6',
  'claude-sonnet-4-5',
  'claude-haiku-4-5',
  'qwen3.7-max',
  'qwen3.7-plus',
  'qwen3.6-plus',
  'qwen3.5-plus'
])

const OPENAI_RESPONSES_MODELS = new Set([
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-5.6',
  'gpt-5.5',
  'gpt-5.5-pro',
  'gpt-5.4',
  'gpt-5.4-pro',
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.3-codex',
  'gpt-5.3-codex-spark',
  'gpt-5.2',
  'gpt-5.2-codex',
  'gpt-5.1',
  'gpt-5.1-codex',
  'gpt-5.1-codex-max',
  'gpt-5.1-codex-mini',
  'gpt-5',
  'gpt-5-codex',
  'gpt-5-nano'
])

function isOpenCodeBaseUrl(baseUrl: string): boolean {
  const normalized = normalizeProviderBaseUrl(baseUrl).toLowerCase()
  return (
    normalized === 'https://opencode.ai/zen/go/v1' || normalized === 'https://opencode.ai/zen/v1'
  )
}

/**
 * OpenCode's zen gateways reject requests that carry no `x-opencode-session`,
 * which they use to route a conversation consistently and to keep prompt
 * caching warm across its turns. Callers that own a conversation should pass
 * its id; everything else shares one stable per-process id so the request is
 * still accepted.
 */
const processOpenCodeSessionId = `nexus-${randomUUID()}`

export function openCodeSessionHeaders(
  baseUrl: string,
  sessionId?: string
): Record<string, string> {
  if (!isOpenCodeBaseUrl(baseUrl)) return {}
  const trimmed = sessionId?.trim()
  return { 'x-opencode-session': trimmed || processOpenCodeSessionId }
}

function normalizeOpenCodeModelId(baseUrl: string, model: string): string {
  const normalizedModel = model.trim()
  if (!isOpenCodeBaseUrl(baseUrl)) return normalizedModel

  return normalizedModel.replace(/^opencode(?:-go)?\//i, '')
}

function usesOpenCodeResponses(baseUrl: string, model: string): boolean {
  const normalizedBaseUrl = normalizeProviderBaseUrl(baseUrl).toLowerCase()
  const normalizedModel = normalizeOpenCodeModelId(baseUrl, model)

  if (normalizedBaseUrl === 'https://opencode.ai/zen/go/v1') {
    return OPEN_CODE_GO_RESPONSES_MODELS.has(normalizedModel)
  }

  if (normalizedBaseUrl === 'https://opencode.ai/zen/v1') {
    return OPEN_CODE_ZEN_RESPONSES_MODELS.has(normalizedModel)
  }

  return false
}

function usesOpenCodeMessages(baseUrl: string, model: string): boolean {
  const normalizedBaseUrl = normalizeProviderBaseUrl(baseUrl).toLowerCase()
  const normalizedModel = normalizeOpenCodeModelId(baseUrl, model)

  if (normalizedBaseUrl === 'https://opencode.ai/zen/go/v1') {
    return OPEN_CODE_GO_MESSAGES_MODELS.has(normalizedModel)
  }

  if (normalizedBaseUrl === 'https://opencode.ai/zen/v1') {
    return OPEN_CODE_ZEN_MESSAGES_MODELS.has(normalizedModel)
  }

  return false
}

function usesOpenAIResponses(baseUrl: string, model: string): boolean {
  return (
    normalizeProviderBaseUrl(baseUrl).toLowerCase() === 'https://api.openai.com/v1' &&
    OPENAI_RESPONSES_MODELS.has(model.trim())
  )
}

/** Which wire format a "custom" provider endpoint speaks for a given model, reusing the exact same detection this module already relies on for direct chat calls so the embedded harness classifies a model identically to everything else. */
export type CustomProviderEndpointStyle = 'chat-completions' | 'responses' | 'messages'

export function resolveCustomProviderEndpointStyle(
  baseUrl: string,
  model: string
): CustomProviderEndpointStyle {
  if (usesOpenCodeResponses(baseUrl, model) || usesOpenAIResponses(baseUrl, model))
    return 'responses'
  if (usesOpenCodeMessages(baseUrl, model)) return 'messages'
  return 'chat-completions'
}

/** Strips an `opencode`/`opencode-go` prefix from a model id when baseUrl is one of OpenCode's own zen endpoints, matching normalizeOpenCodeModelId's behavior for direct calls. */
export function resolveCustomProviderModelId(baseUrl: string, model: string): string {
  return normalizeOpenCodeModelId(baseUrl, model)
}

async function throwProviderError(
  response: Response,
  providerName: string,
  context?: { endpoint: string; model: string }
): Promise<never> {
  let detail = ''
  try {
    const body = await response.text()
    if (body) {
      try {
        const parsed = JSON.parse(body) as {
          error?: { message?: string } | string
          message?: string
        }
        if (typeof parsed.error === 'string') detail = parsed.error
        else if (parsed.error?.message) detail = parsed.error.message
        else if (parsed.message) detail = parsed.message
      } catch {
        detail = body.slice(0, 240)
      }
    }
  } catch {
    // Keep the status error when the provider response body cannot be read.
  }

  throw new Error(
    `${providerName} API error: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ''}${context ? ` [endpoint: ${context.endpoint}; model: ${context.model}]` : ''}`
  )
}

export class OpenAICompatibleProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private providerName = 'OpenAI',
    private sessionId?: string
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, options.model)
    const requestBody = {
      messages,
      model: requestModel,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      stream: options.stream
    }
    const started = Date.now()
    let accumulated = ''
    let statusForLog: number | undefined
    try {
      const res = await fetch(providerEndpointUrl(this.baseUrl, 'chat/completions'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
        },
        body: JSON.stringify(requestBody)
      })
      statusForLog = res.status

      if (!res.ok) {
        await throwProviderError(res, this.providerName, {
          endpoint: 'chat/completions',
          model: requestModel
        })
      }
      if (!res.body) throw new Error('No response body')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (line.trim() === '') continue
          if (line.startsWith('data: ')) {
            const data = line.slice(6)
            if (data === '[DONE]') {
              logAiCall({
                kind: 'openai-compatible',
                provider: this.providerName,
                baseUrl: this.baseUrl,
                model: requestModel,
                endpoint: 'chat/completions',
                request: requestBody,
                response: accumulated,
                responseStatus: statusForLog,
                durationMs: Date.now() - started
              })
              return
            }
            try {
              const parsed = JSON.parse(data)
              if (parsed.choices?.[0]?.delta?.content) {
                accumulated += parsed.choices[0].delta.content
                yield parsed.choices[0].delta.content
              }
            } catch {
              // Ignore parse errors for incomplete chunks
            }
          }
        }
      }

      // SSE gateways are allowed to finish without a trailing newline. Process
      // the buffered final event instead of silently dropping the last JSON
      // characters from a structured response.
      if (buffer.startsWith('data: ')) {
        try {
          const parsed = JSON.parse(buffer.slice(6))
          if (parsed.choices?.[0]?.delta?.content) {
            accumulated += parsed.choices[0].delta.content
            yield parsed.choices[0].delta.content
          }
        } catch {
          // The stream ended with an incomplete event; there is no safe text to yield.
        }
      }

      logAiCall({
        kind: 'openai-compatible',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'chat/completions',
        request: requestBody,
        response: accumulated,
        responseStatus: statusForLog,
        durationMs: Date.now() - started
      })
    } catch (error) {
      logAiCall({
        kind: 'openai-compatible',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'chat/completions',
        request: requestBody,
        response: accumulated || undefined,
        responseStatus: statusForLog,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, model)
    const requestBody = {
      messages: [{ role: 'user', content: 'hello' }],
      model: requestModel,
      max_tokens: 10,
      temperature: 0,
      stream: false
    }
    try {
      const res = await fetch(providerEndpointUrl(this.baseUrl, 'chat/completions'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
        },
        body: JSON.stringify(requestBody)
      })

      if (!res.ok) {
        await throwProviderError(res, this.providerName, {
          endpoint: 'chat/completions',
          model: requestModel
        })
      }
      logAiCall({
        kind: 'openai-compatible-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'chat/completions',
        request: requestBody,
        responseStatus: res.status,
        durationMs: Date.now() - start
      })
      return { model, responseMs: Date.now() - start }
    } catch (error) {
      logAiCall({
        kind: 'openai-compatible-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'chat/completions',
        request: requestBody,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - start
      })
      throw error
    }
  }
}

/** Provider for OpenAI Responses-compatible endpoints such as OpenCode Go. */
export class OpenAIResponsesProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private providerName = 'OpenAI Responses',
    private sessionId?: string
  ) {}

  private inputFromMessages(messages: { role: string; content: string }[]) {
    return messages.map((message) => ({
      role: message.role,
      content: [
        {
          type: message.role === 'assistant' ? 'output_text' : 'input_text',
          text: message.content
        }
      ]
    }))
  }

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, options.model)
    const requestBody = {
      model: requestModel,
      input: this.inputFromMessages(messages),
      max_output_tokens: options.maxTokens,
      temperature: options.temperature,
      stream: options.stream
    }
    const started = Date.now()
    let accumulated = ''
    try {
      for await (const chunk of this.chatInner(messages, options, requestModel)) {
        accumulated += chunk
        yield chunk
      }
      logAiCall({
        kind: 'openai-responses',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'responses',
        request: requestBody,
        response: accumulated,
        durationMs: Date.now() - started
      })
    } catch (error) {
      logAiCall({
        kind: 'openai-responses',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'responses',
        request: requestBody,
        response: accumulated || undefined,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }

  private async *chatInner(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean },
    requestModel: string
  ): AsyncGenerator<string, void, unknown> {
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'responses'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
      },
      body: JSON.stringify({
        model: requestModel,
        input: this.inputFromMessages(messages),
        max_output_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

    if (!res.ok) {
      await throwProviderError(res, this.providerName, {
        endpoint: 'responses',
        model: requestModel
      })
    }
    if (!res.body) throw new Error('No response body')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let emittedDelta = false

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const data = line.slice(6)
        if (data === '[DONE]') return

        try {
          const parsed = JSON.parse(data) as {
            type?: string
            delta?: string
            text?: string
            response?: { output?: Array<{ content?: Array<{ text?: string }> }> }
          }
          if (parsed.type === 'response.output_text.delta' && parsed.delta) {
            emittedDelta = true
            yield parsed.delta
          } else if (!emittedDelta && parsed.type === 'response.output_text.done' && parsed.text) {
            // Some Responses-compatible gateways emit only a completed-text
            // event instead of text deltas.
            yield parsed.text
          } else if (!emittedDelta && parsed.type === 'response.completed') {
            const text = parsed.response?.output
              ?.flatMap((item) => item.content ?? [])
              .map((content) => content.text ?? '')
              .join('')
            if (text) yield text
          }
        } catch {
          // Ignore malformed or incomplete stream events.
        }
      }
    }

    if (!buffer.startsWith('data: ')) return
    try {
      const parsed = JSON.parse(buffer.slice(6)) as {
        type?: string
        delta?: string
        text?: string
        response?: { output?: Array<{ content?: Array<{ text?: string }> }> }
      }
      if (parsed.type === 'response.output_text.delta' && parsed.delta) {
        yield parsed.delta
      } else if (!emittedDelta && parsed.type === 'response.output_text.done' && parsed.text) {
        yield parsed.text
      } else if (!emittedDelta && parsed.type === 'response.completed') {
        const text = parsed.response?.output
          ?.flatMap((item) => item.content ?? [])
          .map((content) => content.text ?? '')
          .join('')
        if (text) yield text
      }
    } catch {
      // The stream ended with an incomplete event; there is no safe text to yield.
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, model)
    const requestBody = {
      model: requestModel,
      input: [
        {
          role: 'user',
          content: [{ type: 'input_text', text: 'hello' }]
        }
      ],
      max_output_tokens: 16,
      temperature: 0,
      stream: false
    }
    try {
      const res = await fetch(providerEndpointUrl(this.baseUrl, 'responses'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
        },
        body: JSON.stringify(requestBody)
      })

      if (!res.ok) {
        await throwProviderError(res, this.providerName, {
          endpoint: 'responses',
          model: requestModel
        })
      }
      logAiCall({
        kind: 'openai-responses-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'responses',
        request: requestBody,
        responseStatus: res.status,
        durationMs: Date.now() - start
      })
      return { model, responseMs: Date.now() - start }
    } catch (error) {
      logAiCall({
        kind: 'openai-responses-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'responses',
        request: requestBody,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - start
      })
      throw error
    }
  }
}

export class AnthropicProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private providerName = 'Anthropic',
    private sessionId?: string
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, options.model)
    const requestBody = {
      messages: messages.filter((m) => m.role !== 'system'),
      system: messages.find((m) => m.role === 'system')?.content || '',
      model: requestModel,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      stream: options.stream
    }
    const started = Date.now()
    let accumulated = ''
    try {
      for await (const chunk of this.chatInner(messages, options, requestModel)) {
        accumulated += chunk
        yield chunk
      }
      logAiCall({
        kind: 'anthropic',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'messages',
        request: requestBody,
        response: accumulated,
        durationMs: Date.now() - started
      })
    } catch (error) {
      logAiCall({
        kind: 'anthropic',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'messages',
        request: requestBody,
        response: accumulated || undefined,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }

  private async *chatInner(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean },
    requestModel: string
  ): AsyncGenerator<string, void, unknown> {
    const systemMessage = messages.find((m) => m.role === 'system')?.content || ''
    const nonSystemMessages = messages.filter((m) => m.role !== 'system')

    const res = await fetch(providerEndpointUrl(this.baseUrl, 'messages'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
      },
      body: JSON.stringify({
        messages: nonSystemMessages,
        system: systemMessage,
        model: requestModel,
        max_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

    if (!res.ok) await throwProviderError(res, this.providerName)
    if (!res.body) throw new Error('No response body')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      let currentEvent = ''
      for (const line of lines) {
        if (line.trim() === '') continue
        if (line.startsWith('event: ')) {
          currentEvent = line.slice(7)
        } else if (line.startsWith('data: ')) {
          const data = line.slice(6)
          try {
            const parsed = JSON.parse(data)
            if (currentEvent === 'content_block_delta' && parsed.delta?.type === 'text_delta') {
              yield parsed.delta.text
            }
          } catch {
            // Ignore parse errors
          }
        }
      }
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, model)
    const requestBody = {
      messages: [{ role: 'user', content: 'hello' }],
      model: requestModel,
      max_tokens: 10,
      temperature: 0,
      stream: false
    }
    try {
      const res = await fetch(providerEndpointUrl(this.baseUrl, 'messages'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          ...openCodeSessionHeaders(this.baseUrl, this.sessionId)
        },
        body: JSON.stringify(requestBody)
      })

      if (!res.ok) await throwProviderError(res, this.providerName)
      logAiCall({
        kind: 'anthropic-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'messages',
        request: requestBody,
        responseStatus: res.status,
        durationMs: Date.now() - start
      })
      return { model, responseMs: Date.now() - start }
    } catch (error) {
      logAiCall({
        kind: 'anthropic-test-connection',
        provider: this.providerName,
        baseUrl: this.baseUrl,
        model: requestModel,
        endpoint: 'messages',
        request: requestBody,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - start
      })
      throw error
    }
  }
}

export class GoogleProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }))
    const requestBody = {
      contents,
      generationConfig: {
        maxOutputTokens: options.maxTokens,
        temperature: options.temperature
      }
    }
    const started = Date.now()
    let accumulated = ''
    try {
      for await (const chunk of this.chatInner(options.model, contents, requestBody)) {
        accumulated += chunk
        yield chunk
      }
      logAiCall({
        kind: 'google',
        baseUrl: this.baseUrl,
        model: options.model,
        endpoint: 'streamGenerateContent',
        request: requestBody,
        response: accumulated,
        durationMs: Date.now() - started
      })
    } catch (error) {
      logAiCall({
        kind: 'google',
        baseUrl: this.baseUrl,
        model: options.model,
        endpoint: 'streamGenerateContent',
        request: requestBody,
        response: accumulated || undefined,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }

  private async *chatInner(
    model: string,
    contents: unknown,
    requestBody: unknown
  ): AsyncGenerator<string, void, unknown> {
    const res = await fetch(
      `${this.baseUrl}/models/${model}:streamGenerateContent?key=${this.apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
      }
    )

    if (!res.ok) await throwProviderError(res, 'Google')
    if (!res.body) throw new Error('No response body')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      try {
        const parts = buffer.match(/"text":\s*"([^"\\]*(?:\\.[^"\\]*)*)"/g)
        if (parts) {
          for (const part of parts) {
            const text = JSON.parse(`{${part}}`).text
            yield text
          }
          buffer = ''
        }
      } catch {
        // Keep buffering
      }
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const requestBody = {
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }]
    }
    try {
      const res = await fetch(
        `${this.baseUrl}/models/${model}:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody)
        }
      )

      if (!res.ok) await throwProviderError(res, 'Google')
      logAiCall({
        kind: 'google-test-connection',
        baseUrl: this.baseUrl,
        model,
        endpoint: 'generateContent',
        request: requestBody,
        responseStatus: res.status,
        durationMs: Date.now() - start
      })
      return { model, responseMs: Date.now() - start }
    } catch (error) {
      logAiCall({
        kind: 'google-test-connection',
        baseUrl: this.baseUrl,
        model,
        endpoint: 'generateContent',
        request: requestBody,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - start
      })
      throw error
    }
  }
}

export function createProvider(
  provider: AIProvider,
  baseUrl: string,
  apiKey: string,
  model = '',
  sessionId?: string
): AIProviderInterface {
  switch (provider) {
    case 'openai': {
      const resolvedBaseUrl = baseUrl || 'https://api.openai.com/v1'
      if (usesOpenAIResponses(resolvedBaseUrl, model)) {
        return new OpenAIResponsesProvider(resolvedBaseUrl, apiKey, 'OpenAI Responses', sessionId)
      }
      return new OpenAICompatibleProvider(resolvedBaseUrl, apiKey, 'OpenAI', sessionId)
    }
    case 'anthropic':
      return new AnthropicProvider(
        baseUrl || 'https://api.anthropic.com/v1',
        apiKey,
        'Anthropic',
        sessionId
      )
    case 'google':
      return new GoogleProvider(
        baseUrl || 'https://generativelanguage.googleapis.com/v1beta',
        apiKey
      )
    case 'custom':
      if (usesOpenCodeResponses(baseUrl, model)) {
        return new OpenAIResponsesProvider(baseUrl, apiKey, 'OpenCode Responses', sessionId)
      }
      if (usesOpenAIResponses(baseUrl, model)) {
        return new OpenAIResponsesProvider(baseUrl, apiKey, 'OpenAI Responses', sessionId)
      }
      if (usesOpenCodeMessages(baseUrl, model)) {
        return new AnthropicProvider(baseUrl, apiKey, 'OpenCode Messages', sessionId)
      }
      return new OpenAICompatibleProvider(
        baseUrl,
        apiKey,
        isOpenCodeBaseUrl(baseUrl) ? 'OpenCode' : 'Custom OpenAI-compatible',
        sessionId
      )
    default:
      throw new Error(`Unsupported provider: ${provider}`)
  }
}
