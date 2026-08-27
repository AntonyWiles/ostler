import type { AIProvider } from '@shared/nexus-api'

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
    private providerName = 'OpenAI'
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, options.model)
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        messages,
        model: requestModel,
        max_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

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
          if (data === '[DONE]') return
          try {
            const parsed = JSON.parse(data)
            if (parsed.choices?.[0]?.delta?.content) {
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
        if (parsed.choices?.[0]?.delta?.content) yield parsed.choices[0].delta.content
      } catch {
        // The stream ended with an incomplete event; there is no safe text to yield.
      }
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, model)
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'hello' }],
        model: requestModel,
        max_tokens: 10,
        temperature: 0,
        stream: false
      })
    })

    if (!res.ok) {
      await throwProviderError(res, this.providerName, {
        endpoint: 'chat/completions',
        model: requestModel
      })
    }
    return { model, responseMs: Date.now() - start }
  }
}

/** Provider for OpenAI Responses-compatible endpoints such as OpenCode Go. */
export class OpenAIResponsesProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private providerName = 'OpenAI Responses'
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
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'responses'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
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
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'responses'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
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
      })
    })

    if (!res.ok) {
      await throwProviderError(res, this.providerName, {
        endpoint: 'responses',
        model: requestModel
      })
    }
    return { model, responseMs: Date.now() - start }
  }
}

export class AnthropicProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private providerName = 'Anthropic'
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const systemMessage = messages.find((m) => m.role === 'system')?.content || ''
    const nonSystemMessages = messages.filter((m) => m.role !== 'system')
    const requestModel = normalizeOpenCodeModelId(this.baseUrl, options.model)

    const res = await fetch(providerEndpointUrl(this.baseUrl, 'messages'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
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
    const res = await fetch(providerEndpointUrl(this.baseUrl, 'messages'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'hello' }],
        model: requestModel,
        max_tokens: 10,
        temperature: 0,
        stream: false
      })
    })

    if (!res.ok) await throwProviderError(res, this.providerName)
    return { model, responseMs: Date.now() - start }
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

    const res = await fetch(
      `${this.baseUrl}/models/${options.model}:streamGenerateContent?key=${this.apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents,
          generationConfig: {
            maxOutputTokens: options.maxTokens,
            temperature: options.temperature
          }
        })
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
    const res = await fetch(`${this.baseUrl}/models/${model}:generateContent?key=${this.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'hello' }] }]
      })
    })

    if (!res.ok) await throwProviderError(res, 'Google')
    return { model, responseMs: Date.now() - start }
  }
}

export function createProvider(
  provider: AIProvider,
  baseUrl: string,
  apiKey: string,
  model = ''
): AIProviderInterface {
  switch (provider) {
    case 'openai': {
      const resolvedBaseUrl = baseUrl || 'https://api.openai.com/v1'
      if (usesOpenAIResponses(resolvedBaseUrl, model)) {
        return new OpenAIResponsesProvider(resolvedBaseUrl, apiKey)
      }
      return new OpenAICompatibleProvider(resolvedBaseUrl, apiKey)
    }
    case 'anthropic':
      return new AnthropicProvider(baseUrl || 'https://api.anthropic.com/v1', apiKey)
    case 'google':
      return new GoogleProvider(
        baseUrl || 'https://generativelanguage.googleapis.com/v1beta',
        apiKey
      )
    case 'custom':
      if (usesOpenCodeResponses(baseUrl, model)) {
        return new OpenAIResponsesProvider(baseUrl, apiKey, 'OpenCode Responses')
      }
      if (usesOpenAIResponses(baseUrl, model)) {
        return new OpenAIResponsesProvider(baseUrl, apiKey)
      }
      if (usesOpenCodeMessages(baseUrl, model)) {
        return new AnthropicProvider(baseUrl, apiKey, 'OpenCode Messages')
      }
      return new OpenAICompatibleProvider(
        baseUrl,
        apiKey,
        isOpenCodeBaseUrl(baseUrl) ? 'OpenCode' : 'Custom OpenAI-compatible'
      )
    default:
      throw new Error(`Unsupported provider: ${provider}`)
  }
}
