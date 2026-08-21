import type { AIProvider } from '@shared/nexus-api'

export interface AIProviderInterface {
  chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown>
  testConnection(model: string): Promise<{ model: string; responseMs: number }>
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

async function throwProviderError(response: Response, providerName: string): Promise<never> {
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
    `${providerName} API error: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ''}`
  )
}

export class OpenAICompatibleProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const res = await fetch(`${normalizeBaseUrl(this.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        messages,
        model: options.model,
        max_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

    if (!res.ok) await throwProviderError(res, 'OpenAI')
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
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const res = await fetch(`${normalizeBaseUrl(this.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'hello' }],
        model,
        max_tokens: 10,
        temperature: 0,
        stream: false
      })
    })

    if (!res.ok) await throwProviderError(res, 'OpenAI')
    return { model, responseMs: Date.now() - start }
  }
}

/** Provider for OpenAI Responses-compatible endpoints such as OpenCode Go. */
export class OpenAIResponsesProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string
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
    const res = await fetch(`${normalizeBaseUrl(this.baseUrl)}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: options.model,
        input: this.inputFromMessages(messages),
        max_output_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

    if (!res.ok) await throwProviderError(res, 'OpenAI Responses')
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
        if (!line.startsWith('data: ')) continue
        const data = line.slice(6)
        if (data === '[DONE]') return

        try {
          const parsed = JSON.parse(data) as { type?: string; delta?: string }
          if (parsed.type === 'response.output_text.delta' && parsed.delta) {
            yield parsed.delta
          }
        } catch {
          // Ignore malformed or incomplete stream events.
        }
      }
    }
  }

  async testConnection(model: string): Promise<{ model: string; responseMs: number }> {
    const start = Date.now()
    const res = await fetch(`${normalizeBaseUrl(this.baseUrl)}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model,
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

    if (!res.ok) await throwProviderError(res, 'OpenAI Responses')
    return { model, responseMs: Date.now() - start }
  }
}

export class AnthropicProvider implements AIProviderInterface {
  constructor(
    private baseUrl: string,
    private apiKey: string
  ) {}

  async *chat(
    messages: { role: string; content: string }[],
    options: { model: string; maxTokens: number; temperature: number; stream: boolean }
  ): AsyncGenerator<string, void, unknown> {
    const systemMessage = messages.find((m) => m.role === 'system')?.content || ''
    const otherMessages = messages.filter((m) => m.role !== 'system')

    const res = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        messages: otherMessages,
        system: systemMessage,
        model: options.model,
        max_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: options.stream
      })
    })

    if (!res.ok) await throwProviderError(res, 'Anthropic')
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
    const res = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'hello' }],
        model,
        max_tokens: 10,
        temperature: 0,
        stream: false
      })
    })

    if (!res.ok) await throwProviderError(res, 'Anthropic')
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
    case 'openai':
      return new OpenAICompatibleProvider(baseUrl || 'https://api.openai.com/v1', apiKey)
    case 'anthropic':
      return new AnthropicProvider(baseUrl || 'https://api.anthropic.com/v1', apiKey)
    case 'google':
      return new GoogleProvider(
        baseUrl || 'https://generativelanguage.googleapis.com/v1beta',
        apiKey
      )
    case 'custom':
      if (
        normalizeBaseUrl(baseUrl) === 'https://opencode.ai/zen/go/v1' &&
        ['grok-4.5', 'gpt-5.6-luna', 'muse-spark-1.2-contributor'].includes(model)
      ) {
        return new OpenAIResponsesProvider(baseUrl, apiKey)
      }
      return new OpenAICompatibleProvider(baseUrl, apiKey)
    default:
      throw new Error(`Unsupported provider: ${provider}`)
  }
}
