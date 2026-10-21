import type { WatchedProject } from '@shared/ostler-api'
import { projectFolder } from '@shared/project-folder'
import {
  basenameAny,
  cleanText,
  firstString,
  isObject,
  projectMatch,
  sanitizeText as sanitizeSessionText
} from '../../scripts/agent-session-parser-core.cjs'

export type AgentSessionMessage = {
  role: 'user' | 'assistant' | 'reasoning'
  content: string
}

export type AgentProjectMatch =
  | { status: 'matched'; id: string; name: string }
  | { status: 'unmatched' }
  | { status: 'ambiguous'; candidates: { id: string; name: string }[] }

export interface ParsedAgentSession {
  messages: AgentSessionMessage[]
  projectName: string
  projectDirectory: string
  projectMatch: AgentProjectMatch
}

export class AgentSessionFormatError extends Error {
  constructor(
    readonly code: 'SESSION_FORMAT_CHANGED' | 'PROJECT_MATCH_FAILED',
    message: string
  ) {
    super(`${code}: ${message}`)
    this.name = 'AgentSessionFormatError'
  }
}

export function matchAgentProject(
  projectDirectory: string,
  projectName: string,
  projects: WatchedProject[]
): AgentProjectMatch {
  // Agent sessions run in a folder, so only projects with one can match.
  const withFolders = projects.flatMap((project) => {
    const folder = projectFolder(project)
    return folder === null ? [] : [{ id: project.id, name: project.name, path: folder }]
  })
  const match = projectMatch({ directory: projectDirectory, projectName }, withFolders)
  return match.status === 'unresolved' ? { status: 'unmatched' } : match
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

function sanitizeText(text: string, directory: string, projectName: string): string {
  return sanitizeSessionText(text, { directory, projectName, stripUrls: true })
}

export function sanitizeForProject(text: string, directory: string, projectName: string): string {
  return sanitizeText(text, directory, projectName)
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
    throw new AgentSessionFormatError(
      'SESSION_FORMAT_CHANGED',
      `found ${malformedLineCount} malformed JSONL line(s)`
    )
  }
  return records
}

function contentBlockMessages(
  role: string,
  content: unknown,
  directory: string,
  projectName: string
): AgentSessionMessage[] {
  const blocks = Array.isArray(content) ? content : [content]
  const messages: AgentSessionMessage[] = []
  for (const block of blocks) {
    if (typeof block === 'string') {
      const text = sanitizeText(conversationText(role, block.trim()), directory, projectName)
      if (text) messages.push({ role: role as 'user' | 'assistant', content: text })
      continue
    }
    if (!isObject(block)) continue
    const type = firstString(block.type).toLowerCase()
    if (type === 'tool_use' || type === 'tool_result' || type === 'image') continue
    const reasoning = type === 'thinking' || type === 'reasoning' || type === 'assistant_reasoning'
    const rawText = reasoning
      ? (block.thinking ?? block.summary ?? block.text ?? block.content)
      : (block.text ?? block.output_text ?? block.input_text ?? block.content)
    const cleaned = cleanText(rawText)
    const text = sanitizeText(
      reasoning ? cleaned : conversationText(role, cleaned),
      directory,
      projectName
    )
    if (text)
      messages.push({
        role: reasoning ? 'reasoning' : (role as 'user' | 'assistant'),
        content: text
      })
  }
  return messages
}

function messagesFromRecord(
  record: Record<string, unknown>,
  directory: string,
  projectName: string
): AgentSessionMessage[] {
  const envelope =
    record.type === 'response_item' && isObject(record.payload) ? record.payload : record
  const role = firstString(
    envelope.role,
    isObject(record.message) ? record.message.role : undefined,
    record.type
  ).toLowerCase()
  if (role !== 'user' && role !== 'assistant') return []
  const message = isObject(record.message) ? record.message : envelope
  return contentBlockMessages(
    role,
    message.content ?? message.text ?? message.input ?? message.output,
    directory,
    projectName
  )
}

function hasConversationShape(records: Record<string, unknown>[]): boolean {
  return records.some((record) => {
    if (record.type === 'user' || record.type === 'assistant') return true
    if (record.type !== 'response_item' || !isObject(record.payload)) return false
    return ['message', 'reasoning', 'assistant_reasoning'].includes(
      firstString(record.payload.type).toLowerCase()
    )
  })
}

export function parseAgentSession(
  raw: string,
  projects: WatchedProject[],
  includeReasoning = true
): ParsedAgentSession {
  const records = parseRecords(raw)
  const metadataRecord = records.find((record) => record.type === 'session_meta')
  const metadata = isObject(metadataRecord?.payload) ? metadataRecord.payload : {}
  const git = isObject(metadata.git) ? metadata.git : {}
  const cwdRecord = records.find((record) => firstString(record.cwd, record.working_directory))
  const projectDirectory = firstString(
    metadata.cwd,
    metadata.working_directory,
    metadata.project_path,
    cwdRecord?.cwd,
    cwdRecord?.working_directory
  )
  const repositoryUrl = firstString(
    metadata.repository_url,
    git.repository_url,
    cwdRecord?.repository_url
  )
  const projectName =
    basenameAny(projectDirectory) || basenameAny(repositoryUrl.replace(/\.git$/, ''))
  if (!hasConversationShape(records)) {
    throw new AgentSessionFormatError(
      'SESSION_FORMAT_CHANGED',
      'no user/assistant conversation records were recognized'
    )
  }
  if (!projectName) {
    throw new AgentSessionFormatError(
      'SESSION_FORMAT_CHANGED',
      'the session did not contain a project working directory or repository name'
    )
  }
  const projectMatch = matchAgentProject(projectDirectory, projectName, projects)
  if (projectMatch.status !== 'matched') {
    const detail =
      projectMatch.status === 'ambiguous'
        ? `project identity is ambiguous (${projectMatch.candidates.map((candidate) => candidate.name).join(', ')})`
        : `no registered Ostler project matches ${projectName}`
    throw new AgentSessionFormatError('PROJECT_MATCH_FAILED', detail)
  }
  const messages = records.flatMap((record) =>
    messagesFromRecord(record, projectDirectory, projectName).filter(
      (message) => includeReasoning || message.role !== 'reasoning'
    )
  )
  const userCount = messages.filter((message) => message.role === 'user').length
  const assistantCount = messages.filter((message) => message.role === 'assistant').length
  if (!userCount || !assistantCount) {
    throw new AgentSessionFormatError(
      'SESSION_FORMAT_CHANGED',
      `recognized ${userCount} user and ${assistantCount} assistant/agent message(s); both roles are required`
    )
  }
  return { messages, projectName, projectDirectory, projectMatch }
}
