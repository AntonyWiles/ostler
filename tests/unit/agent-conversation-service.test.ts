import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentConversationService } from '../../electron/services/agent-conversation-service'
import { EventDatabase } from '../../electron/services/event-database'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true })
})

describe('AgentConversationService', () => {
  it('imports supported JSONL sessions from an explicitly registered source folder', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-conversations-'))
    temporaryDirectories.push(root)
    const source = path.join(root, '.codex', 'sessions', '2026')
    fs.mkdirSync(source, { recursive: true })
    const transcriptPath = path.join(source, 'rollout.jsonl')
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({
          type: 'user',
          message: { role: 'user', content: 'Investigate idle CPU use.' }
        }),
        JSON.stringify({
          type: 'assistant',
          message: { role: 'assistant', content: 'The watcher is recursive.' }
        }),
        '{not valid json}'
      ].join('\n')
    )
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource('project-one', source)
    const service = new AgentConversationService(database)

    const result = await service.scan({
      id: 'project-one',
      name: 'One',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    })

    expect(result).toMatchObject({ scanned: 1, imported: 1 })
    expect(database.getAgentConversationSources('project-one')[0].lastImportedAt).toEqual(
      expect.any(Number)
    )
    expect(database.getAgentConversations('project-one')).toMatchObject([
      {
        provider: 'codex',
        title: 'Investigate idle CPU use.',
        messageCount: 2,
        content: expect.stringContaining('[assistant] The watcher is recursive.')
      }
    ])
    database.close()
  })

  it('removes imported conversations when their source folder is removed', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-conversations-'))
    temporaryDirectories.push(root)
    const source = path.join(root, '.claude')
    fs.mkdirSync(source)
    fs.writeFileSync(
      path.join(source, 'session.jsonl'),
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'Plan a task.' } })
    )
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource('project-two', source)
    const service = new AgentConversationService(database)
    await service.scan({
      id: 'project-two',
      name: 'Two',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    })

    database.removeAgentConversationSource('project-two', source)
    expect(database.getAgentConversationSources('project-two')).toEqual([])
    expect(database.getAgentConversations('project-two')).toEqual([])
    database.close()
  })
})
