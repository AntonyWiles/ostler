import type { IncomingMessage, ServerResponse } from 'http'

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024

export function bearerToken(req: IncomingMessage): string {
  const authorization = req.headers.authorization ?? ''
  return authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : ''
}

export async function readJsonRecord(
  req: IncomingMessage,
  maximumBytes = DEFAULT_MAX_BODY_BYTES
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += buffer.length
    if (size > maximumBytes) throw new Error('Request body too large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    throw new Error('Request body must be valid JSON')
  }
}

export function respondJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}
