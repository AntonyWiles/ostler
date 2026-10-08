import React, { useEffect, useState } from 'react'
import { RendererProject } from '@shared/nexus-api'
import { isHarnessPort } from '@shared/harness-url'

export function AutomationPromptCard({ project }: { project: RendererProject }) {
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

  const canGenerate = project.hasAutomationToken && isHarnessPort(automationPort) && task.trim()

  return (
    <div className="nexus-project-detail-card">
      <div className="nexus-knowledge-toolbar">
        <h2>Agent Task Prompt</h2>
      </div>
      {!project.hasAutomationToken ? (
        <p className="nexus-project-detail-empty">
          Generate an automation token for this project first, in the Agents tab under Harness
          settings → Planning automation API.
        </p>
      ) : (
        <>
          <p className="nexus-project-detail-harness-help">
            Describe what you want an external AI to do, then generate a ready-to-paste prompt that
            includes the connection details and API instructions it needs.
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
            className="btn btn-secondary"
            disabled={!canGenerate}
            onClick={async () => {
              if (!isHarnessPort(automationPort)) {
                setError('Automation API port is unavailable')
                return
              }
              setError(null)
              // Main builds the prompt (it holds the token) and copies it.
              const r = await window.nexusAPI.copyAutomationTaskPrompt(project.id, task)
              if (!r.ok) {
                setError(r.error)
                return
              }
              setGeneratedPrompt(r.value)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            }}
          >
            Generate and copy
          </button>
          {error && <p className="nexus-project-tasks-error">{error}</p>}
          {generatedPrompt && (
            <>
              <textarea
                style={{ width: '100%' }}
                rows={12}
                readOnly
                aria-label="Prompt preview, token hidden"
                value={generatedPrompt}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  const r = await window.nexusAPI.copyAutomationTaskPrompt(project.id, task)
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
