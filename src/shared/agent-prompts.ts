import { buildAutomationBaseUrl, buildHarnessBaseUrl } from './harness-url'

/**
 * Every prompt Nexus hands to an agent that carries a credential. They are
 * built only in the main process, which holds the tokens: the renderer asks
 * main to build one, main copies it to the clipboard, and the renderer shows
 * the masked preview (`maskSecrets`). One builder per prompt, so the copy a
 * human pastes and the preview they read never drift apart.
 */

/** How a secret is shown on screen: bullets and its last four characters. */
export function maskSecret(secret: string): string {
  return `••••${secret.slice(-4)}`
}

/** `text` with every occurrence of each non-empty secret masked. */
export function maskSecrets(text: string, secrets: readonly (string | undefined)[]): string {
  let masked = text
  for (const secret of secrets) {
    if (secret) masked = masked.split(secret).join(maskSecret(secret))
  }
  return masked
}

export interface HarnessSessionPromptTarget {
  id: string
  token: string
  workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
}

export function buildHarnessSessionPrompt(
  port: number,
  projectId: string,
  session: HarnessSessionPromptTarget,
  task: { title: string; details: string | null }
): string {
  return (
    (session.workspace
      ? ''
      : 'This project is not a Git repo, so there is no isolated workspace - use the Code tab, working directly in the project.\n\n') +
    `Base URL: ${buildHarnessBaseUrl(port, projectId)}\n` +
    `\nAuthorization header:\nBearer ${session.token}\n\n` +
    `You are session ${session.id}. Your assigned task is reserved for you:\n` +
    `Task: ${task.title}\n` +
    (task.details ? `Details: ${task.details}\n` : '') +
    `\nFIRST ACTION — REQUIRED BEFORE STARTING WORK:\n` +
    `Run this command now:\n` +
    `curl.exe -fsS -H "Authorization: Bearer ${session.token}" "${buildHarnessBaseUrl(port, projectId)}/help"\n\n` +
    `Do not inspect files or begin the task until that request succeeds. The successful request claims your reserved task and returns the harness API contract. If it fails, stop and report the connection error instead of working outside Nexus.\n\n` +
    `This session already exists. Never call POST /session/start, and do not create or claim a task yourself.\n` +
    `Work only on the assigned task. REQUIRED HANDOFF DOCUMENTATION: before reporting completion, update the appropriate project documentation with what you changed, verification performed, issues or risks found, work that remains incomplete, and clear instructions or context for the next agent. Commit that documentation with your work. Then report completion through the documented session update route. If you need a human decision, use the documented question route.\n\n` +
    (session.workspace
      ? `You are already in the isolated working directory. Your executable baseline is ${session.workspace.baseBranch} at ${session.workspace.baseCommit}. Do all work here, not in the human project checkout; human-only Git activity may be newer but is unavailable to you until Nexus explicitly imports it.`
      : `Work in the project directory directly.`)
  )
}

/** The shared-token connection text from Settings › Connect manually. */
export function buildHarnessConnectionText(
  port: number,
  projectId: string,
  harnessToken: string
): string {
  return `Base URL: ${buildHarnessBaseUrl(port, projectId)}\nAuthorization: Bearer ${harnessToken}\n\nFirst call GET /help (with the Authorization header) to see the available routes and how to use them.`
}

/** The automation-API connection text from Settings › Planning automation API. */
export function buildAutomationConnectionText(
  port: number,
  projectId: string,
  automationToken: string
): string {
  return [
    `Base URL: ${buildAutomationBaseUrl(port, projectId)}`,
    `Project ID: ${projectId}`,
    `Authorization: Bearer ${automationToken}`,
    '',
    'First call GET /help (with the Authorization header) to see the available routes and how to use them.'
  ].join('\n')
}

const AUTOMATION_TASK_PROMPT = `You are being connected to Nexus, a project-management dashboard. It exposes a small local HTTP API ("the automation API") so you can read the current plan for a project and create or update goals, milestones, work items, and blockers on the human's behalf.

CONNECTION
Base URL: {{baseUrl}}
Project ID: {{projectId}}
Authorization header (send on every request except /help): Bearer {{token}}

Call GET {{baseUrl}}/help first (no auth needed) to confirm the route list.

RESPONSE ENVELOPE
Every response is JSON: {"ok":true,"value":...} on success, or {"ok":false,"error":"..."} on failure. Status codes: 200 success, 400 invalid request, 401 bad/missing token, 404 unknown route/project. Always check "ok" before trusting "value".

CONCEPTS
Goal -> Milestone -> Work item is the planning hierarchy (a work item is a task/ticket). A separate "harness task" is a queue entry that gets an agent to actually execute something now; create one explicitly if you want work picked up, or pass autoQueue:true when creating a work item. A blocker records something stopping a work item from progressing.

ENDPOINTS (all paths below are relative to the base URL above)
GET  /help                                no auth
GET  /status                              queue counts, planning status/metrics
GET  /report                              full harness report
GET  /tasks                               list queued harness tasks
POST /tasks                               {title, description?, details?, priority?, workItemId?}
POST /tasks/reorder                       {taskIds: string[]}
PATCH /tasks/:taskId/priority             {priority}
GET  /goals                               list goals
POST /goals                               {title, outcome?}
PATCH /goals/:goalId                      {title?, outcome?, status?}
POST /goals/:goalId/split                 {items:[{type:"milestone"|"work-item", ...fields}]} -> per-item {index, ok, value|error}
GET  /milestones                          list milestones
POST /milestones                          {name, outcome?, goalId?, targetDate?, successCriteria?}
PATCH /milestones/:milestoneId            same fields, all optional
GET  /work-items                          list work items
POST /work-items                          {title, description?, status?, priority?, milestoneId?, labels?, acceptanceCriteria?, dependencyIds?, targetDate?, autoQueue?}
PATCH /work-items/:workItemId             same fields as POST
GET  /blockers                            list blockers (each includes its work item)
POST /blockers                            {workItemId, description, resolutionOptions?}
POST /blockers/:blockerId/resolve         {choice, note?}

Priority values: "low" | "medium" | "high" | "critical". IDs are opaque strings returned by prior calls - never invent one. This token only grants access to this one project. Errors are informative - relay "error" back to the human rather than retrying blindly.

YOUR TASK
{{task}}`

/** The Agent Task Prompt card's prompt: the automation API's instructions plus the human's task. */
export function buildAutomationTaskPrompt(
  port: number,
  projectId: string,
  automationToken: string,
  task: string
): string {
  const baseUrl = buildAutomationBaseUrl(port, projectId)
  return AUTOMATION_TASK_PROMPT.replace('{{baseUrl}}', baseUrl)
    .replace('{{baseUrl}}', baseUrl)
    .replace('{{projectId}}', projectId)
    .replace('{{token}}', automationToken)
    .replace('{{task}}', task.trim() || '(describe what you want the agent to do here)')
}
