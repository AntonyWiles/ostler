import React, { useEffect, useState } from 'react'
import { WatchedProject } from '@shared/nexus-api'
import { buildAutomationBaseUrl, isHarnessPort } from '../../lib/harness-url'

const AGENT_API_INSTRUCTIONS = `You are being connected to Nexus, a project-management dashboard. It exposes a small local HTTP API ("the automation API") so you can read the current plan for a project and create or update goals, milestones, work items, and blockers on the human's behalf.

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

function buildPrompt(baseUrl: string, projectId: string, token: string, task: string): string {
  return AGENT_API_INSTRUCTIONS.replace('{{baseUrl}}', baseUrl)
    .replace('{{projectId}}', projectId)
    .replace('{{token}}', token)
    .replace('{{task}}', task.trim() || '(describe what you want the agent to do here)')
}

export function AutomationPromptCard({ project }: { project: WatchedProject }) {
  const [automationPort, setAutomationPort] = useState<number | null>(null)
  const [task, setTask] = useState('')
  const [generatedPrompt, setGeneratedPrompt] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getConfig().then((res) => {
      if (res.ok) setAutomationPort(res.value.automationApi.port)
    })
  }, [])

  const canGenerate = Boolean(project.automationToken) && isHarnessPort(automationPort) && task.trim()

  return (
    <div className="nexus-project-detail-card">
      <div className="nexus-knowledge-toolbar">
        <h2>Agent Task Prompt</h2>
      </div>
      {!project.automationToken ? (
        <p className="nexus-project-detail-empty">
          Generate an automation token for this project first, in the Agents tab under Harness
          settings → Planning automation API.
        </p>
      ) : (
        <>
          <p className="nexus-project-detail-harness-help">
            Describe what you want an external AI to do, then generate a ready-to-paste prompt
            that includes the connection details and API instructions it needs.
          </p>
          <textarea
            style={{ width: '100%' }}
            rows={3}
            placeholder="e.g. Create a new task that checks the weather"
            value={task}
            onChange={(e) => {
              setTask(e.target.value)
              setGeneratedPrompt('')
            }}
          />
          <button
            type="button"
            className="nexus-project-detail-btn-secondary"
            disabled={!canGenerate}
            onClick={() => {
              if (!isHarnessPort(automationPort)) {
                setError('Automation API port is unavailable')
                return
              }
              setError(null)
              const baseUrl = buildAutomationBaseUrl(automationPort, project.id)
              setGeneratedPrompt(buildPrompt(baseUrl, project.id, project.automationToken!, task))
              setCopied(false)
            }}
          >
            Generate
          </button>
          {error && <p className="nexus-project-tasks-error">{error}</p>}
          {generatedPrompt && (
            <>
              <textarea style={{ width: '100%' }} rows={12} readOnly value={generatedPrompt} />
              <button
                type="button"
                className="nexus-project-detail-btn-secondary"
                onClick={async () => {
                  const r = await window.nexusAPI.copyText(generatedPrompt)
                  if (!r.ok) setError(r.error)
                  else {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  }
                }}
              >
                {copied ? 'Copied' : 'Copy prompt'}
              </button>
            </>
          )}
        </>
      )}
    </div>
  )
}
