import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../../src/shared/nexus-api'
import {
  AI_CONTEXT_KINDS,
  AI_CONTEXT_READERS,
  AI_NEVER_SENT,
  buildAiPrivacyStatement
} from '../../electron/services/ai-privacy'

const root = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

/** The services that build what an AI request sends. Read whole. */
const AI_SERVICES = [
  'electron/services/ai-service.ts',
  'electron/services/ai-planning-service.ts',
  'electron/services/task-review-service.ts',
  'electron/services/library-ai-parts.ts'
]

/** The handlers that gather evidence for a model call. Only their own registrations are read. */
const AI_HANDLERS: Record<string, string[]> = {
  'electron/ipc/ai-handlers.ts': ['SEND_MESSAGE', 'CREATE_CONVERSATION', 'TASK_REVIEW_REFRESH'],
  'electron/ipc/planning-handlers.ts': [
    'BREAK_DOWN_PLANNING_GOAL',
    'IMPROVE_PLANNING_WORK_ITEM',
    'REVIEW_AI_MILESTONE',
    'GENERATE_AI_NEXT_TASKS',
    'GENERATE_AI_PROJECT_BRIEF',
    'REGENERATE_AI_PROJECT_BRIEF_ACTION'
  ],
  'electron/ipc/planning-workflow-handlers.ts': [
    'PROPOSE_AI_GOAL_FROM_LIBRARY',
    'GENERATE_AI_MASTER_PLAN',
    'START_AI_TASK_SPLIT',
    'REVIEW_TASK_STATUS'
  ]
}

const READ_CALL =
  /\b(?:this\.)?(?:database|planningService|harnessService|library|libraryService|gitReader|getLibrary\(\))\??\.(\w+)\(/g
const INJECTED_READ =
  /\bthis\.(getRepositoryOutline|getPlanningSnapshot|readCommitsNotInCheckout)\b/g

function handlerChunks(source: string, channels: string[]): string {
  const chunks = source.split(/\n {2}(?=(?:handleIpc|projectIpc|mutatingIpc)\()/)
  return chunks
    .filter((chunk) => channels.some((channel) => chunk.includes(`IPC_CHANNELS.${channel}`)))
    .join('\n')
}

function readsIn(text: string): Set<string> {
  const names = new Set<string>()
  for (const match of text.matchAll(READ_CALL)) names.add(match[1])
  return names
}

describe('What Nexus AI sends', () => {
  it('covers every read an AI request makes', () => {
    const reads = new Set<string>()
    for (const file of AI_SERVICES) readsIn(read(file)).forEach((name) => reads.add(name))
    for (const [file, channels] of Object.entries(AI_HANDLERS)) {
      readsIn(handlerChunks(read(file), channels)).forEach((name) => reads.add(name))
    }
    // The AI chat's planning snapshot is built in ai-handlers' AIService factory.
    const factory = read('electron/ipc/ai-handlers.ts').split('const getAiService')[1] ?? ''
    readsIn(factory.split('handleIpc(')[0]).forEach((name) => reads.add(name))
    // Reads handed to the services as functions.
    for (const file of AI_SERVICES) {
      for (const match of read(file).matchAll(INJECTED_READ)) {
        reads.add(match[1])
      }
    }
    reads.delete('getPlanningSnapshot') // listGoals, listMilestones, listWorkItems, read above
    reads.delete('readCommitsNotInCheckout') // unexportedControlCommits, mapped as activity

    // The scan finds the reads it is meant to find.
    for (const known of ['listWorkItems', 'getGitEvents', 'buildLibraryAiContext']) {
      expect(reads).toContain(known)
    }
    expect(reads).toContain('getRepositoryOutline')

    const unlisted = [...reads].filter((name) => !(name in AI_CONTEXT_READERS)).sort()
    expect(
      unlisted,
      'A new kind of AI context: add it to AI_CONTEXT_READERS and say so in AI_CONTEXT_KINDS'
    ).toEqual([])
  })

  it('names every kind of context it maps a read to', () => {
    for (const kind of Object.values(AI_CONTEXT_READERS)) {
      if (kind !== null) expect(Object.keys(AI_CONTEXT_KINDS)).toContain(kind)
    }
    const used = new Set(Object.values(AI_CONTEXT_READERS).filter(Boolean))
    expect([...used].sort()).toEqual(
      Object.keys(AI_CONTEXT_KINDS)
        .filter((kind) => kind !== 'conversation' || used.has('conversation'))
        .sort()
    )
  })

  it('lists what can be sent, what never is, and where it goes', () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.ai.provider = 'openai'
    config.ai.apiKey = 'key'
    config.ai.model = 'gpt-4.1-mini'
    const statement = buildAiPrivacyStatement(config)
    expect(statement.canSend.map((entry) => entry.id)).toEqual(Object.keys(AI_CONTEXT_KINDS))
    expect(statement.neverSent).toEqual(AI_NEVER_SENT)
    expect(statement.neverSent.join(' ')).toMatch(/Human only/)
    expect(statement.neverSent.join(' ')).toMatch(/keys and tokens/)
    expect(statement.destination).toEqual({
      configured: true,
      providerName: 'OpenAI',
      url: 'https://api.openai.com/v1',
      local: false
    })
  })
})
