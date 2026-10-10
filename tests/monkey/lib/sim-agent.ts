import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import type { Recorder } from './recorder'

/**
 * The monkey playing an external coding agent: it self-registers with the
 * project's shared token over the harness HTTP API, exactly as a fresh CLI
 * agent would after reading GET /help, claims a queued task, writes files in
 * its own workspace, commits, and reports. It exists so the review, merge and
 * discard screens get real sessions to show without a paid model.
 *
 * Every call is recorded. A response that would leave a real agent confused
 * is a finding about the API, not about the agent.
 */

export interface SimSession {
  id: string
  token: string
  workspace: { worktreePath: string; branchName: string; setup?: { status?: string } } | null
}

export interface SimTask {
  id: string
  title: string
  details?: string
  status: string
  planningWorkItemId?: string | null
}

export class HarnessCallError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export class SimAgent {
  session: SimSession | null = null

  constructor(
    private readonly baseUrl: string,
    private readonly bootstrapToken: string,
    private readonly recorder: Recorder,
    readonly name: string
  ) {
    recorder.secret(bootstrapToken)
  }

  async call<T>(method: 'GET' | 'POST', route: string, body?: unknown): Promise<T> {
    const started = Date.now()
    const token = this.session?.token ?? this.bootstrapToken
    let status = 0
    try {
      const response = await fetch(`${this.baseUrl}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      status = response.status
      const raw = await response.text()
      let parsed: unknown = raw
      try {
        parsed = raw ? JSON.parse(raw) : null
      } catch {
        // Plain text answers are kept as they are.
      }
      if (!response.ok) {
        const message =
          parsed && typeof parsed === 'object' && 'error' in parsed
            ? String((parsed as { error: unknown }).error)
            : raw.slice(0, 300)
        throw new HarnessCallError(status, message)
      }
      // Every JSON answer is { ok: true, value }.
      if (parsed && typeof parsed === 'object' && 'ok' in parsed && 'value' in parsed) {
        parsed = (parsed as { value: unknown }).value
      }
      this.recorder.action({
        kind: 'agent',
        target: `${this.name}: ${method} ${route.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ':id')}`,
        value: String(status),
        durationMs: Date.now() - started,
        ok: true
      })
      return parsed as T
    } catch (error) {
      this.recorder.action({
        kind: 'agent',
        target: `${this.name}: ${method} ${route.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ':id')}`,
        value: String(status || 'no answer'),
        durationMs: Date.now() - started,
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
      throw error
    }
  }

  async help(): Promise<{ instructions: string; routes: unknown[] }> {
    return this.call('GET', '/help')
  }

  async start(title: string, overview: string): Promise<SimSession> {
    const session = await this.call<SimSession>('POST', '/session/start', { title, overview })
    this.session = session
    this.recorder.secret(session.token)
    return session
  }

  /** Waits while Nexus prepares the workspace (dependency install). */
  async waitForSetup(timeoutMs = 10 * 60_000): Promise<string> {
    const session = this.requireSession()
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const state = await this.call<{ workspace?: { setup?: { status?: string } } }>(
        'GET',
        `/session/${session.id}`
      )
      const status = state.workspace?.setup?.status ?? 'none'
      if (status !== 'running') return status
      if (Date.now() > deadline) throw new Error('Workspace setup was still running after the wait')
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }

  async tasks(): Promise<SimTask[]> {
    const result = await this.call<SimTask[] | { tasks: SimTask[] }>('GET', '/tasks')
    return Array.isArray(result) ? result : result.tasks
  }

  async claim(taskId: string): Promise<unknown> {
    return this.call('POST', `/tasks/${taskId}/claim`, { sessionId: this.requireSession().id })
  }

  async release(taskId: string): Promise<unknown> {
    return this.call('POST', `/tasks/${taskId}/release`, { sessionId: this.requireSession().id })
  }

  async blocker(
    taskId: string,
    description: string,
    resolutionOptions: string[]
  ): Promise<unknown> {
    return this.call('POST', `/tasks/${taskId}/blocker`, {
      sessionId: this.requireSession().id,
      description,
      resolutionOptions
    })
  }

  async ask(question: string): Promise<{ id: string }> {
    return this.call('POST', `/session/${this.requireSession().id}/ask`, { question })
  }

  /** Polls until the question is answered; returns the answer, or null after the wait. */
  async waitForAnswer(questionId: string, timeoutMs: number): Promise<string | null> {
    const session = this.requireSession()
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const state = await this.call<{
        questions?: { id: string; status: string; answer?: string }[]
      }>('GET', `/session/${session.id}`)
      const question = state.questions?.find((entry) => entry.id === questionId)
      if (question?.status === 'answered') return question.answer ?? ''
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
    return null
  }

  /** Writes files into the session's own workspace and commits them. */
  commitFiles(files: { path: string; content: string }[], message: string): string[] {
    const workspace = this.requireSession().workspace
    if (!workspace) throw new Error('This session has no Git workspace')
    for (const file of files) {
      const target = path.join(workspace.worktreePath, file.path)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, file.content)
    }
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', workspace.worktreePath, ...args], {
        stdio: 'pipe',
        encoding: 'utf8'
      })
    git('add', '--', ...files.map((file) => file.path))
    git(
      '-c',
      `user.name=${this.name}`,
      '-c',
      'user.email=monkey-agent@nexus.invalid',
      'commit',
      '--no-gpg-sign',
      '-m',
      message
    )
    this.recorder.action({
      kind: 'agent',
      target: `${this.name}: git commit`,
      value: `${files.length} file(s): ${message}`,
      durationMs: 0,
      ok: true
    })
    return files.map((file) => file.path)
  }

  async complete(taskId: string, filesChanged: string[], summary: string): Promise<unknown> {
    return this.call('POST', `/tasks/${taskId}/complete`, {
      sessionId: this.requireSession().id,
      report: { filesChanged, summary }
    })
  }

  private requireSession(): SimSession {
    if (!this.session) throw new Error(`${this.name} has not started a session`)
    return this.session
  }
}
