import { useEffect, useState } from 'react'
import { RendererProject } from '@shared/nexus-api'
import { isHarnessPort } from '@shared/harness-url'
import { Button, Card, InlineAlert, Section, TextArea } from '../../ui'
import { Copy } from '../../ui/icons'
import '../planning/planning-dialogs.css'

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

  const markCopied = () => {
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Card as="section">
      <Section
        title="Agent task prompt"
        headingLevel={2}
        description={
          project.hasAutomationToken
            ? 'Describe what you want an external AI to do, then generate a ready-to-paste prompt that includes the connection details and API instructions it needs.'
            : undefined
        }
      >
        {!project.hasAutomationToken ? (
          <p className="dialog-muted">
            Generate an automation token for this project first, in Settings › Agents under
            Automation API.
          </p>
        ) : (
          <div className="dialog-form">
            <TextArea
              label="What should the AI do?"
              rows={3}
              placeholder="e.g. Create a new task that checks the weather"
              value={task}
              onChange={(e) => {
                setTask(e.target.value)
                setGeneratedPrompt('')
              }}
            />
            <div>
              <Button
                variant="secondary"
                icon={Copy}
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
                  markCopied()
                }}
              >
                Generate and copy
              </Button>
            </div>
            {error && <InlineAlert tone="danger">{error}</InlineAlert>}
            {generatedPrompt && (
              <>
                <TextArea
                  label="Prompt preview, token hidden"
                  rows={12}
                  readOnly
                  value={generatedPrompt}
                />
                <div>
                  <Button
                    variant="secondary"
                    icon={Copy}
                    onClick={async () => {
                      const r = await window.nexusAPI.copyAutomationTaskPrompt(project.id, task)
                      if (!r.ok) setError(r.error)
                      else markCopied()
                    }}
                  >
                    {copied ? 'Copied' : 'Copy prompt'}
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Section>
    </Card>
  )
}
