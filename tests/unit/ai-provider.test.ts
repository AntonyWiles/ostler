import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createProvider,
  OpenAICompatibleProvider,
  OpenAIResponsesProvider
} from '../../electron/services/ai-provider'

const OPEN_CODE_BASE_URL = 'https://opencode.ai/zen/go/v1'
const MODEL = 'muse-spark-1.2-contributor'

describe('ai-provider.ts', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses the Responses API for the OpenCode Go Muse model', () => {
    const provider = createProvider('custom', OPEN_CODE_BASE_URL, 'test-key', MODEL)

    expect(provider).toBeInstanceOf(OpenAIResponsesProvider)
  })

  it('keeps ordinary custom providers on chat completions', () => {
    const provider = createProvider('custom', 'https://example.test/v1', 'test-key', 'test-model')

    expect(provider).toBeInstanceOf(OpenAICompatibleProvider)
  })

  it('tests a Responses endpoint without exposing the API key in the request body', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200, statusText: 'OK' }))
    const provider = new OpenAIResponsesProvider(OPEN_CODE_BASE_URL, 'test-key')

    await expect(provider.testConnection(MODEL)).resolves.toMatchObject({ model: MODEL })

    expect(fetchMock).toHaveBeenCalledWith(
      `${OPEN_CODE_BASE_URL}/responses`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-key' }),
        body: expect.stringContaining(`"model":"${MODEL}"`)
      })
    )
    expect(fetchMock.mock.calls[0][1]?.body).not.toContain('test-key')
  })

  it('reads streamed Responses output deltas', async () => {
    const stream = [
      'event: response.output_text.delta\n',
      'data: {"type":"response.output_text.delta","delta":"Hello"}\n\n',
      'data: {"type":"response.output_text.delta","delta":" world"}\n\n',
      'data: [DONE]\n\n'
    ].join('')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stream, { status: 200 }))
    const provider = new OpenAIResponsesProvider(OPEN_CODE_BASE_URL, 'test-key')
    const chunks: string[] = []

    for await (const chunk of provider.chat([{ role: 'user', content: 'hello' }], {
      model: MODEL,
      maxTokens: 10,
      temperature: 0,
      stream: true
    })) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual(['Hello', ' world'])
  })

  it('includes a safe provider error detail for authentication failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'invalid API key' } }), {
        status: 401,
        statusText: 'Unauthorized'
      })
    )
    const provider = new OpenAIResponsesProvider(OPEN_CODE_BASE_URL, 'test-key')

    await expect(provider.testConnection(MODEL)).rejects.toThrow(
      'OpenAI Responses API error: 401 Unauthorized — invalid API key'
    )
  })
})
