import path from 'node:path'
import type { WatchedProject } from '@shared/nexus-api'

export type CodexSessionMessage = {
  role: 'user' | 'assistant' | 'reasoning'
  content: string
}

export type CodexProjectMatch =
  | { status: 'matched'; id: string; name: string }
  | { status: 'unmatched' }
  | { status: 'ambiguous'; candidates: { id: string; name: string }[] }

export interface ParsedCodexSession {
  messages: CodexSessionMessage[]
  projectName: string
  projectDirectory: string
  projectMatch: CodexProjectMatch
}

export class CodexSessionFormatError extends Error {
  constructor(
    readonly code: 'CODEX_FORMAT_CHANGED' | 'PROJECT_MATCH_FAILED',
    message: string
  ) {
    super(`${code}: ${message}`)
    this.name = 'CodexSessionFormatError'
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textFrom(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(textFrom).filter(Boolean).join('\n')
  if (!isObject(value)) return ''
  return [
    value.text,
    value.output_text,
    value.input_text,
    value.summary_text,
    value.content,
    value.summary,
    value.value
  ]
    .map(textFrom)
    .filter(Boolean)
    .join('\n')
}

function cleanText(value: unknown): string {
  return textFrom(value).replace(/\r\n/g, '\n').trim()
}

function firstString(...values: unknown[]): string {
  return (
    values
      .find((value) => typeof value === 'string' && value.trim())
      ?.toString()
      .trim() || ''
  )
}

function basenameAny(value: string): string {
  const normalized = value.replace(/[\\/]+$/, '')
  return path.win32.basename(normalized) || path.posix.basename(normalized)
}

function comparablePath(value: string): string {
  return value
    .replace(/[\\/]+/g, '\\')
    .replace(/\\$/, '')
    .toLowerCase()
}

function projectFolderName(project: WatchedProject): string {
  return basenameAny(project.path || project.name)
}

export function matchCodexProject(
  projectDirectory: string,
  projectName: string,
  projects: WatchedProject[]
): CodexProjectMatch {
  const exactPathMatches = projectDirectory
    ? projects.filter(
        (project) => comparablePath(project.path) === comparablePath(projectDirectory)
      )
    : []
  const folderMatches = projects.filter(
    (project) => projectFolderName(project).toLowerCase() === projectName.toLowerCase()
  )
  const nameMatches = projects.filter(
    (project) => project.name.trim().toLowerCase() === projectName.toLowerCase()
  )
  const candidates = [
    ...new Map(
      [...(exactPathMatches.length ? exactPathMatches : [...folderMatches, ...nameMatches])].map(
        (project) => [project.id, project]
      )
    ).values()
  ]

  if (candidates.length === 1) {
    return {
      status: 'matched',
      id: candidates[0].id,
      name: candidates[0].name || projectFolderName(candidates[0])
    }
  }
  if (candidates.length > 1) {
    return {
      status: 'ambiguous',
      candidates: candidates.map((project) => ({
        id: project.id,
        name: project.name || projectFolderName(project)
      }))
    }
  }
  return { status: 'unmatched' }
}

function conversationText(role: string, content: string): string {
  if (role !== 'user') return content
  if (
    /^\s*(?:<recommended_plugins>|# AGENTS\.md instructions|<environment_context>)/i.test(content)
  ) {
    const end = content.indexOf('</environment_context>')
    return end >= 0 ? content.slice(end + '</environment_context>'.length).trim() : ''
  }
  return content
}

function normalizePathReference(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/$/, '')
}

function sanitizePathReference(value: string, directory: string, projectName: string): string {
  const normalized = normalizePathReference(value)
  if (!normalized) return ''
  const root = normalizePathReference(directory)
  if (root && normalized.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
    return `${projectName}\\${normalized.slice(root.length + 1).replace(/\//g, '\\')}`
  }
  if (root && normalized.toLowerCase() === root.toLowerCase()) return projectName
  if (/^[A-Za-z]:\//.test(normalized) || normalized.startsWith('/')) return basenameAny(normalized)
  return normalized.replace(/\//g, '\\')
}

function sanitizeText(text: string, directory: string, projectName: string): string {
  return text
    .replace(/https?:\/\/[^\s"'`<>|]+/gi, '')
    .replace(/[A-Za-z]:[\\/][^\s"'`<>|]+/g, (rawPath) => {
      const trailing = rawPath.match(/[\]}'"`,.;:!?]+$/)?.[0] || ''
      const core = trailing ? rawPath.slice(0, -trailing.length) : rawPath
      return `${sanitizePathReference(core, directory, projectName)}${trailing}`
    })
}

export function sanitizeForProject(text: string, directory: string, projectName: string): string {
  return sanitizeText(text, directory, projectName)
}

export function containsCodexRecords(raw: string): boolean {
  return raw.split(/\r?\n/).some((line) => {
    if (!line.trim()) return false
    try {
      const record = JSON.parse(line) as Record<string, unknown>
      return record.type === 'session_meta' || record.type === 'response_item'
    } catch {
      return false
    }
  })
}

function parseRecords(raw: string): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = []
  let malformedLineCount = 0
  for (const line of raw.split(/\r?\n/).filter((candidate) => candidate.trim())) {
    try {
      const record = JSON.parse(line)
      if (isObject(record)) records.push(record)
      else malformedLineCount++
    } catch {
      malformedLineCount++
    }
  }
  if (malformedLineCount) {
    throw new CodexSessionFormatError(
      'CODEX_FORMAT_CHANGED',
      `found ${malformedLineCount} malformed JSONL line(s)`
    )
  }
  return records
}

export function parseCodexSession(
  raw: string,
  projects: WatchedProject[],
  includeReasoning = true
): ParsedCodexSession {
  const records = parseRecords(raw)
  const sessionMeta = records.find((record) => record.type === 'session_meta')
  const payload = isObject(sessionMeta?.payload) ? sessionMeta.payload : {}
  const git = isObject(payload.git) ? payload.git : {}
  const projectDirectory = firstString(payload.cwd, payload.working_directory, payload.project_path)
  const repositoryUrl = firstString(payload.repository_url, git.repository_url)
  const projectName =
    basenameAny(projectDirectory) || basenameAny(repositoryUrl.replace(/\.git$/, ''))
  const projectMatch = matchCodexProject(projectDirectory, projectName, projects)
  const hasCodexRecords = records.some(
    (record) => record.type === 'session_meta' || record.type === 'response_item'
  )
  if (!hasCodexRecords) {
    throw new CodexSessionFormatError(
      'CODEX_FORMAT_CHANGED',
      'no Codex session_meta or response_item records were recognized'
    )
  }
  if (!projectName) {
    throw new CodexSessionFormatError(
      'CODEX_FORMAT_CHANGED',
      'the session did not contain a project working directory or repository name'
    )
  }
  if (projectMatch.status !== 'matched') {
    const detail =
      projectMatch.status === 'ambiguous'
        ? `project identity is ambiguous (${projectMatch.candidates.map((candidate) => candidate.name).join(', ')})`
        : `no registered Nexus project matches ${projectName}`
    throw new CodexSessionFormatError('PROJECT_MATCH_FAILED', detail)
  }

  const messages: CodexSessionMessage[] = []
  for (const record of records) {
    if (record.type !== 'response_item' || !isObject(record.payload)) continue
    const item = record.payload
    const itemType = firstString(item.type).toLowerCase()
    if (itemType === 'message') {
      const role = firstString(item.role).toLowerCase()
      if (role !== 'user' && role !== 'assistant') continue
      const content = conversationText(
        role,
        sanitizeText(cleanText(item.content ?? item.text), projectDirectory, projectName)
      )
      if (content) messages.push({ role, content })
    } else if (
      includeReasoning &&
      (itemType === 'reasoning' || itemType === 'assistant_reasoning')
    ) {
      const content = sanitizeText(cleanText(item.summary), projectDirectory, projectName)
      if (content) messages.push({ role: 'reasoning', content })
    }
  }

  const userCount = messages.filter((message) => message.role === 'user').length
  const assistantCount = messages.filter((message) => message.role === 'assistant').length
  if (!userCount || !assistantCount) {
    throw new CodexSessionFormatError(
      'CODEX_FORMAT_CHANGED',
      `recognized ${userCount} user and ${assistantCount} assistant/agent message(s); both roles are required`
    )
  }
  return { messages, projectName, projectDirectory, projectMatch }
}

export function extractLegacyMessages(raw: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const record = JSON.parse(line) as Record<string, unknown>
      const message = isObject(record.message)
        ? record.message
        : isObject(record.payload)
          ? record.payload
          : record
      const role = String(message.role ?? record.role ?? record.type ?? '').toLowerCase()
      if (!['user', 'assistant', 'developer', 'system'].includes(role)) continue
      const content = textFrom(
        message.content ?? message.text ?? message.input ?? message.output
      ).trim()
      if (content) messages.push({ role, content })
    } catch {
      // Legacy providers are best-effort. Codex records use the strict parser above.
    }
  }
  return messages
}
