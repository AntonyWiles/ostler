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
          type: 'session_meta',
          payload: { cwd: root, session_id: 'legacy-test-session' }
        }),
        JSON.stringify({
          type: 'response_item',
          payload: { type: 'message', role: 'user', content: 'Investigate idle CPU use.' }
        }),
        JSON.stringify({
          type: 'response_item',
          payload: { type: 'message', role: 'assistant', content: 'The watcher is recursive.' }
        })
      ].join('\n')
    )
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource('project-one', source)
    const project = {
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
    }
    const service = new AgentConversationService(database, () => [project])

    const result = await service.scan(project)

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

  it('imports Codex sessions only when their working directory matches one registered project', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-conversations-'))
    temporaryDirectories.push(root)
    const source = path.join(root, '.codex', 'sessions')
    fs.mkdirSync(source, { recursive: true })
    fs.writeFileSync(
      path.join(source, 'rollout.jsonl'),
      [
        JSON.stringify({ type: 'session_meta', payload: { cwd: root, session_id: 'session-1' } }),
        JSON.stringify({
          type: 'response_item',
          payload: {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: 'Review this project.' }]
          }
        }),
        JSON.stringify({
          type: 'response_item',
          payload: {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'The project is ready for review.' }]
          }
        })
      ].join('\n')
    )
    const project = {
      id: 'project-codex',
      name: 'Codex project',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    }
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource(project.id, source)
    const service = new AgentConversationService(database, () => [project])

    const result = await service.scan(project)

    expect(result).toMatchObject({ scanned: 1, imported: 1, skipped: 0, errors: [] })
    expect(database.getAgentConversations(project.id)[0]).toMatchObject({
      provider: 'codex',
      messageCount: 2,
      title: 'Review this project.'
    })
    database.close()
  })

  it('rejects a Codex session when no registered project matches its working directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-conversations-'))
    temporaryDirectories.push(root)
    const otherProjectRoot = path.join(root, 'other-project')
    const source = path.join(root, '.codex', 'sessions')
    fs.mkdirSync(source, { recursive: true })
    fs.mkdirSync(otherProjectRoot)
    fs.writeFileSync(
      path.join(source, 'rollout.jsonl'),
      [
        JSON.stringify({ type: 'session_meta', payload: { cwd: otherProjectRoot } }),
        JSON.stringify({
          type: 'response_item',
          payload: { type: 'message', role: 'user', content: 'Hello' }
        }),
        JSON.stringify({
          type: 'response_item',
          payload: { type: 'message', role: 'assistant', content: 'Hi' }
        })
      ].join('\n')
    )
    const project = {
      id: 'project-codex',
      name: 'Current project',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    }
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource(project.id, source)
    const service = new AgentConversationService(database, () => [project])

    const result = await service.scan(project)

    expect(result.imported).toBe(0)
    expect(result.skipped).toBe(1)
    expect(result.errors[0]).toContain('PROJECT_MATCH_FAILED')
    expect(database.getAgentConversations(project.id)).toEqual([])
    database.close()
  })

  it('recursively imports generic Claude-style JSONL and keeps text/thinking while excluding tools', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-agent-conversations-'))
    temporaryDirectories.push(root)
    const source = path.join(root, '.claude', 'projects')
    const nested = path.join(source, 'C--generic-project', 'session-1', 'subagents')
    fs.mkdirSync(nested, { recursive: true })
    fs.writeFileSync(
      path.join(nested, 'session.jsonl'),
      [
        JSON.stringify({ type: 'bridge-session', sessionId: 'session-1' }),
        JSON.stringify({
          type: 'user',
          cwd: root,
          message: { role: 'user', content: [{ type: 'text', text: 'Inspect the project.' }] }
        }),
        JSON.stringify({
          type: 'assistant',
          cwd: root,
          message: {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'The project needs a focused check.' },
              { type: 'tool_use', name: 'Read', input: { path: 'C:\\private\\secret.ts' } },
              { type: 'text', text: 'The project is ready for a focused check.' }
            ]
          }
        }),
        JSON.stringify({
          type: 'user',
          cwd: root,
          message: {
            role: 'user',
            content: [{ type: 'tool_result', content: 'raw tool output should not be imported' }]
          }
        })
      ].join('\n')
    )
    const project = {
      id: 'project-claude',
      name: 'Generic project',
      path: root,
      color: '#fff',
      enabled: true,
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'token'
    }
    const database = new EventDatabase(path.join(root, 'events.db'))
    database.addAgentConversationSource(project.id, source)
    const service = new AgentConversationService(database, () => [project])

    const result = await service.scan(project)
    const conversation = database.getAgentConversations(project.id)[0]

    expect(result).toMatchObject({ scanned: 1, imported: 1, skipped: 0, errors: [] })
    expect(conversation).toMatchObject({ provider: 'claude', messageCount: 3 })
    expect(conversation.content).toContain('[reasoning] The project needs a focused check.')
    expect(conversation.content).toContain('[assistant] The project is ready for a focused check.')
    expect(conversation.content).not.toContain('raw tool output')
    expect(conversation.content).not.toContain('private')
    database.close()
  })
})
