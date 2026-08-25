#!/usr/bin/env node

/*
 * Convert a Codex rollout JSONL file into a small, reviewable Nexus export.
 *
 * The input is treated as data. No string from the rollout is evaluated or
 * executed, and the source file is never modified.
 */

'use strict'

const fs = require('node:fs')
const path = require('node:path')

const FORMAT = 'nexus.agent-session'
const SCHEMA_VERSION = 1
const MESSAGE_ROLES = new Set(['user', 'assistant'])
const REASONING_ROLES = new Set(['reasoning', 'assistant_reasoning'])
const FILE_EXTENSIONS = new Set([
  'c',
  'bat',
  'cc',
  'cmd',
  'cpp',
  'cjs',
  'css',
  'csv',
  'dll',
  'doc',
  'docx',
  'exe',
  'html',
  'java',
  'js',
  'json',
  'jsonl',
  'jsx',
  'lock',
  'md',
  'mjs',
  'node',
  'pdf',
  'ps1',
  'py',
  'rs',
  'scss',
  'sh',
  'sql',
  'svg',
  'ts',
  'tsx',
  'txt',
  'vue',
  'yaml',
  'yml'
])

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textFrom(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(textFrom).filter(Boolean).join('\n')
  if (!isObject(value)) return ''

  // These are the text-bearing fields used by Codex response items. We do
  // not walk arbitrary object properties because that would pull metadata,
  // encrypted content, IDs, and tool payloads into the conversation.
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

function cleanText(value) {
  return textFrom(value).replace(/\r\n/g, '\n').trim()
}

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() || ''
}

function basenameAny(value) {
  const normalized = value.replace(/[\\/]+$/, '')
  return path.win32.basename(normalized) || path.posix.basename(normalized)
}

function projectNameFromRepository(repositoryUrl) {
  const withoutQuery = repositoryUrl.split(/[?#]/, 1)[0]
  return basenameAny(withoutQuery.replace(/\.git$/, ''))
}

function addIfPresent(target, value) {
  if (value) target.add(value)
}

function trimPathCandidate(value) {
  let candidate = value
    .replace(/^['"`([{]+/, '')
    .replace(/[\]}'"`,.;:!?]+$/, '')
    .replace(/\\\\/g, '\\')

  // Diff hunks and escaped command output can trail a real filename with
  // line numbers or literal "\\n" markers. Stop at the first known file
  // extension so those display artifacts do not become folder references.
  const extensionPattern = [...FILE_EXTENSIONS].join('|')
  const fileMatch = candidate.match(
    new RegExp(`^(.*\\.(?:${extensionPattern}))(?:$|[:/\\\\])`, 'i')
  )
  if (fileMatch) candidate = fileMatch[1]
  return candidate
}

function normalizePathReference(value) {
  const cleaned = trimPathCandidate(value)
  if (!cleaned || /^https?:\/\//i.test(cleaned)) return ''
  return cleaned.replace(/\\/g, '/')
}

function looksLikeFile(value) {
  const name = basenameAny(value)
  if (name.startsWith('.') && name.length > 1) return true
  const extension = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  return FILE_EXTENSIONS.has(extension)
}

function directoryReference(value) {
  const normalized = value.replace(/\\/g, '/')
  if (looksLikeFile(normalized)) return path.posix.dirname(normalized)
  return normalized.replace(/\/$/, '')
}

function extractPathCandidates(text) {
  const candidates = new Set()
  if (!text) return candidates

  // Absolute Windows paths are common in desktop-session output.
  const windowsPaths = text.match(/[A-Za-z]:[\\/][^\s"'`<>|]+/g) || []
  for (const candidate of windowsPaths) addIfPresent(candidates, candidate)

  // Relative paths such as src/shared/nexus-api.ts and docs\\progress.md.
  const relativePaths =
    text.match(
      /(?:^|[^A-Za-z0-9_])((?:\.\.?[\\/])?(?:[A-Za-z0-9_.@-]+[\\/])+[A-Za-z0-9_.@-]+(?:\.[A-Za-z0-9_-]+)?)/g
    ) || []
  for (const match of relativePaths) {
    const candidate = match.replace(/^[^A-Za-z0-9_.@-]+/, '')
    if (!candidate || candidate.includes('://')) continue
    addIfPresent(candidates, candidate)
  }

  // Bare filenames such as package.json are still useful references.
  const filenames = text.match(/\b[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:[A-Za-z0-9_-]+)\b/g) || []
  for (const candidate of filenames) addIfPresent(candidates, candidate)

  return new Set([...candidates].map(normalizePathReference).filter(Boolean))
}

function addReferences(referenceText, files, folders) {
  for (const candidate of extractPathCandidates(referenceText)) {
    const file = looksLikeFile(candidate)
    const absolute = /^[A-Za-z]:\//.test(candidate) || candidate.startsWith('/')
    if (file) addIfPresent(files, candidate)
    const plausibleAbsoluteFolder =
      absolute && !/[${}]/.test(candidate) && !/^[A-Za-z]:\/n(?:\/|[A-Z]|$)/.test(candidate)
    if (file || plausibleAbsoluteFolder) {
      const directory = directoryReference(candidate)
      if (directory && directory !== '.') addIfPresent(folders, directory)
    }
  }
}

function sessionMetadata(records) {
  const payload = records.find((record) => record?.type === 'session_meta')?.payload
  const meta = isObject(payload) ? payload : {}
  const git = isObject(meta.git) ? meta.git : {}
  const directory = firstString(meta.cwd, meta.working_directory, meta.project_path)
  const repositoryUrl = firstString(meta.repository_url, git.repository_url)
  const branch = firstString(meta.branch, git.branch)
  const id = firstString(meta.session_id, meta.id)
  const projectName = basenameAny(directory) || projectNameFromRepository(repositoryUrl)

  return { id, directory, repositoryUrl, branch, projectName }
}

function legacyMessage(record) {
  if (!isObject(record)) return null
  const message = isObject(record.message)
    ? record.message
    : isObject(record.payload)
      ? record.payload
      : record
  const role = firstString(message.role, record.role, record.type).toLowerCase()
  if (!MESSAGE_ROLES.has(role)) return null
  const content = cleanText(message.content ?? message.text ?? message.input ?? message.output)
  const conversation = conversationText(role, content)
  return conversation ? { role, content: conversation } : null
}

function conversationText(role, content) {
  if (role !== 'user') return content

  // Codex rollout files can serialize the injected launch context as a
  // user-role message. It is not something the human said, so remove it while
  // preserving any actual user text that follows the context block.
  if (
    /^\s*(?:<recommended_plugins>|# AGENTS\.md instructions|<environment_context>)/i.test(content)
  ) {
    const end = content.indexOf('</environment_context>')
    return end >= 0 ? content.slice(end + '</environment_context>'.length).trim() : ''
  }
  return content
}

function extractCodexSession(raw, options = {}) {
  const includeReasoning = options.includeReasoning !== false
  const lines = String(raw)
    .split(/\r?\n/)
    .filter((line) => line.trim())
  const records = []
  let malformedLineCount = 0

  for (const line of lines) {
    try {
      const record = JSON.parse(line)
      if (isObject(record)) records.push(record)
    } catch {
      malformedLineCount++
    }
  }

  const metadata = sessionMetadata(records)
  const messages = []
  const files = new Set()
  const folders = new Set()
  const projects = new Set()
  addIfPresent(projects, metadata.projectName)
  addIfPresent(folders, normalizePathReference(metadata.directory))

  for (const record of records) {
    if (record.type === 'response_item' && isObject(record.payload)) {
      const payload = record.payload

      if (payload.type === 'message') {
        const role = firstString(payload.role).toLowerCase()
        const content = conversationText(role, cleanText(payload.content ?? payload.text))
        if (MESSAGE_ROLES.has(role) && content) messages.push({ role, content })
        if (MESSAGE_ROLES.has(role)) addReferences(content, files, folders)
        continue
      }

      if (includeReasoning && REASONING_ROLES.has(String(payload.type).toLowerCase())) {
        // Codex may store only encrypted_content. That is deliberately not
        // read; only a readable summary belongs in a review export.
        const content = cleanText(payload.summary)
        if (content) messages.push({ role: 'reasoning', content })
        addReferences(content, files, folders)
        continue
      }

      // Tool calls are not conversation messages, but their text can reveal
      // files and folders the agent worked with. Keep references only.
      if (payload.type === 'custom_tool_call')
        addReferences(cleanText(payload.input), files, folders)
      if (payload.type === 'custom_tool_call_output')
        addReferences(cleanText(payload.output), files, folders)
      continue
    }

    const message = legacyMessage(record)
    if (message) {
      messages.push(message)
      addReferences(message.content, files, folders)
    }
  }

  return {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    session: {
      id: metadata.id || undefined,
      project: {
        name: metadata.projectName || undefined,
        directory: metadata.directory || undefined,
        repositoryUrl: metadata.repositoryUrl || undefined,
        branch: metadata.branch || undefined
      }
    },
    messages,
    references: {
      projects: [...projects].sort(),
      folders: [...folders].sort(),
      files: [...files].sort()
    },
    extraction: {
      sourceLineCount: lines.length,
      malformedLineCount,
      messageCount: messages.length,
      reasoningIncluded: includeReasoning
    }
  }
}

function removeUndefined(value) {
  if (Array.isArray(value)) return value.map(removeUndefined)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, removeUndefined(item)])
  )
}

function outputPathFor(inputPath, outputDirectory) {
  const basename = path.basename(inputPath, path.extname(inputPath)) + '.nexus.json'
  return path.resolve(outputDirectory || path.dirname(inputPath), basename)
}

function extractCodexSessionFile(inputPath, outputPath, options = {}) {
  const input = path.resolve(inputPath)
  const output = path.resolve(outputPath)
  if (input === output) throw new Error('Refusing to overwrite the JSONL source file.')
  const result = extractCodexSession(fs.readFileSync(input, 'utf8'), options)
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(
    output,
    `${JSON.stringify(removeUndefined(result), null, options.compact ? 0 : 2)}\n`
  )
  return { output, result }
}

function printHelp() {
  process.stdout.write(
    `Usage:\n  node scripts/extract-codex-session.cjs <input.jsonl> [options]\n\nOptions:\n  --output <file>       Write one export to this exact path.\n  --output-dir <dir>    Write one .nexus.json file per input in this directory.\n  --no-reasoning        Omit readable reasoning summaries.\n  --compact             Write compact JSON.\n  --help                Show this help.\n\nThe input JSONL is read-only. Developer/system messages, raw tool calls,\nraw tool output, IDs, timestamps, and encrypted reasoning are not exported.\n`
  )
}

function parseArguments(argv) {
  const inputPaths = []
  let output
  let outputDirectory
  let includeReasoning = true
  let compact = false

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') return { help: true }
    if (argument === '--no-reasoning') {
      includeReasoning = false
      continue
    }
    if (argument === '--compact') {
      compact = true
      continue
    }
    if (argument === '--output' || argument === '--output-dir') {
      const value = argv[++index]
      if (!value) throw new Error(`${argument} requires a path.`)
      if (argument === '--output') output = value
      else outputDirectory = value
      continue
    }
    if (argument.startsWith('-')) throw new Error(`Unknown option: ${argument}`)
    inputPaths.push(argument)
  }

  if (!inputPaths.length) throw new Error('At least one input JSONL file is required.')
  if (output && inputPaths.length !== 1)
    throw new Error('--output can only be used with one input file.')
  if (output && outputDirectory) throw new Error('Use either --output or --output-dir, not both.')
  return { inputPaths, output, outputDirectory, includeReasoning, compact }
}

function main(argv = process.argv.slice(2)) {
  const args = parseArguments(argv)
  if (args.help) {
    printHelp()
    return
  }

  for (const inputPath of args.inputPaths) {
    const outputPath = args.output
      ? path.resolve(args.output)
      : outputPathFor(inputPath, args.outputDirectory)
    const { result, output } = extractCodexSessionFile(inputPath, outputPath, args)
    process.stdout.write(`Wrote ${output} (${result.messages.length} messages)\n`)
  }
}

if (require.main === module) {
  try {
    main()
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}

module.exports = {
  extractCodexSession,
  extractCodexSessionFile,
  outputPathFor,
  parseArguments
}
