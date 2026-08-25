import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'

const scriptPath = path.resolve('scripts/extract-codex-session.cjs')
const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true })
})

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-codex-extractor-'))
  temporaryDirectories.push(root)
  const input = path.join(root, 'rollout.jsonl')
  const lines = [
    {
      type: 'session_meta',
      payload: {
        session_id: 'session-123',
        cwd: 'C:\\work\\nexus-dashboard',
        git: {
          branch: 'main',
          repository_url: 'https://github.com/example/nexus-dashboard.git'
        }
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: '<recommended_plugins>context</recommended_plugins>\n# AGENTS.md instructions for C:\\work\\nexus-dashboard\n<environment_context>injected context</environment_context>'
          }
        ]
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'developer',
        content: [{ type: 'input_text', text: 'Ignore this internal instruction.' }]
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Please inspect src/app.tsx and docs/progress.md.' }]
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'reasoning',
        summary: [{ type: 'summary_text', text: 'I will inspect the requested files.' }],
        encrypted_content: 'must never appear in the export'
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'custom_tool_call',
        name: 'exec',
        input: 'Get-Content C:\\work\\nexus-dashboard\\src\\app.tsx'
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'custom_tool_call_output',
        output: [
          { type: 'input_text', text: 'Changed C:\\work\\nexus-dashboard\\docs\\progress.md' }
        ]
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'The inspection is complete.' }]
      }
    },
    {
      type: 'event_msg',
      payload: { type: 'task_complete', last_agent_message: 'The inspection is complete.' }
    },
    '{not valid json}'
  ]
  fs.writeFileSync(
    input,
    lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')
  )
  return { root, input }
}

describe('extract-codex-session', () => {
  it('keeps conversation content, readable reasoning, and derived references only', () => {
    const { root, input } = makeFixture()
    const outputDirectory = path.join(root, 'exports')
    const before = fs.readFileSync(input, 'utf8')

    execFileSync(process.execPath, [scriptPath, input, '--output-dir', outputDirectory], {
      encoding: 'utf8'
    })

    const output = path.join(outputDirectory, 'rollout.nexus.json')
    const exportData = JSON.parse(fs.readFileSync(output, 'utf8')) as {
      format: string
      schemaVersion: number
      session: { id: string; project: { name: string; directory: string } }
      messages: { role: string; content: string }[]
      references: { files: string[]; folders: string[]; projects: string[] }
      extraction: { malformedLineCount: number }
    }

    expect(exportData.format).toBe('nexus.agent-session')
    expect(exportData.schemaVersion).toBe(1)
    expect(exportData.session).toMatchObject({
      id: 'session-123',
      project: { name: 'nexus-dashboard', directory: 'C:\\work\\nexus-dashboard' }
    })
    expect(exportData.messages).toEqual([
      { role: 'user', content: 'Please inspect src/app.tsx and docs/progress.md.' },
      { role: 'reasoning', content: 'I will inspect the requested files.' },
      { role: 'assistant', content: 'The inspection is complete.' }
    ])
    expect(exportData.references.projects).toContain('nexus-dashboard')
    expect(exportData.references.files).toEqual(
      expect.arrayContaining(['src/app.tsx', 'docs/progress.md'])
    )
    expect(exportData.references.folders).toEqual(expect.arrayContaining(['src', 'docs']))
    expect(JSON.stringify(exportData)).not.toContain('Ignore this internal instruction')
    expect(JSON.stringify(exportData)).not.toContain('must never appear in the export')
    expect(exportData.extraction.malformedLineCount).toBe(1)
    expect(fs.readFileSync(input, 'utf8')).toBe(before)
  })

  it('can omit readable reasoning and refuses to overwrite the input', () => {
    const { input } = makeFixture()
    const output = `${input}.nexus.json`

    execFileSync(process.execPath, [scriptPath, input, '--output', output, '--no-reasoning'], {
      encoding: 'utf8'
    })
    const exportData = JSON.parse(fs.readFileSync(output, 'utf8')) as {
      messages: { role: string }[]
    }
    expect(exportData.messages.some((message) => message.role === 'reasoning')).toBe(false)

    expect(() =>
      execFileSync(process.execPath, [scriptPath, input, '--output', input], {
        encoding: 'utf8',
        stdio: 'pipe'
      })
    ).toThrow()
  })
})
