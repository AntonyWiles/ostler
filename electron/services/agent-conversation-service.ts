import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type {
  AgentConversation,
  AgentConversationImportResult,
  WatchedProject
} from '@shared/nexus-api'
import type { EventDatabase } from './event-database'

const MAX_FILES_PER_SOURCE = 2_000
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TRANSCRIPT_CHARS = 160_000
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'cache', 'logs', 'tmp'])

type ConversationProvider = AgentConversation['provider']

function textFrom(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(textFrom).filter(Boolean).join('\n')
  if (!value || typeof value !== 'object') return ''
  const item = value as Record<string, unknown>
  return [item.text, item.content, item.value, item.input_text, item.output_text]
    .map(textFrom)
    .filter(Boolean)
    .join('\n')
}

function extractMessages(raw: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const record = JSON.parse(line) as Record<string, unknown>
      const message =
        record.message && typeof record.message === 'object'
          ? (record.message as Record<string, unknown>)
          : record.payload && typeof record.payload === 'object'
            ? (record.payload as Record<string, unknown>)
            : record
      const role = String(message.role ?? record.role ?? record.type ?? '').toLowerCase()
      if (!['user', 'assistant', 'developer', 'system'].includes(role)) continue
      const content = textFrom(
        message.content ?? message.text ?? message.input ?? message.output
      ).trim()
      if (content) messages.push({ role, content })
    } catch {
      // A malformed JSONL line is not a reason to discard an otherwise useful session.
    }
  }
  return messages
}

function providerFor(filePath: string): ConversationProvider {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase()
  if (normalized.includes('/.codex/') || normalized.includes('/codex/')) return 'codex'
  if (normalized.includes('/.claude/') || normalized.includes('/claude/')) return 'claude'
  return 'other'
}

export class AgentConversationService {
  constructor(private readonly database: EventDatabase) {}

  async scan(project: WatchedProject): Promise<AgentConversationImportResult> {
    const result: AgentConversationImportResult = {
      scanned: 0,
      imported: 0,
      skipped: 0,
      errors: []
    }
    for (const source of this.database.getAgentConversationSources(project.id)) {
      const conversations: AgentConversation[] = []
      try {
        const root = fs.realpathSync.native(source.path)
        const files = this.findTranscriptFiles(root, result)
        for (const filePath of files) {
          result.scanned++
          try {
            const stat = fs.statSync(filePath)
            if (stat.size > MAX_FILE_BYTES) {
              result.skipped++
              continue
            }
            const messages = extractMessages(fs.readFileSync(filePath, 'utf8'))
            if (!messages.length) {
              result.skipped++
              continue
            }
            const content = messages
              .map((message) => `[${message.role}] ${message.content}`)
              .join('\n\n')
              .slice(0, MAX_TRANSCRIPT_CHARS)
            const firstUser = messages.find((message) => message.role === 'user')?.content
            conversations.push({
              id: createHash('sha256')
                .update(`${project.id}:${filePath}`)
                .digest('hex')
                .slice(0, 32),
              projectId: project.id,
              sourcePath: source.path,
              sourceFile: filePath,
              provider: providerFor(filePath),
              title: (firstUser || path.basename(filePath)).replace(/\s+/g, ' ').slice(0, 160),
              content,
              messageCount: messages.length,
              modifiedAt: stat.mtimeMs,
              importedAt: Date.now()
            })
          } catch (error) {
            result.errors.push(`${filePath}: ${String(error)}`)
          }
        }
        this.database.replaceAgentConversationsForSource(project.id, source.path, conversations)
        result.imported += conversations.length
      } catch (error) {
        result.errors.push(`${source.path}: ${String(error)}`)
      }
    }
    return result
  }

  private findTranscriptFiles(root: string, result: AgentConversationImportResult): string[] {
    const files: string[] = []
    const visit = (directory: string) => {
      if (files.length >= MAX_FILES_PER_SOURCE) return
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (files.length >= MAX_FILES_PER_SOURCE) return
        if (entry.isSymbolicLink()) continue
        const fullPath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
          if (!SKIPPED_DIRECTORIES.has(entry.name.toLowerCase())) visit(fullPath)
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl'))
          files.push(fullPath)
      }
    }
    try {
      visit(root)
    } catch (error) {
      result.errors.push(`${root}: ${String(error)}`)
    }
    return files
  }
}
