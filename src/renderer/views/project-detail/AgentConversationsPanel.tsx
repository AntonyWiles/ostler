import React, { useState, useEffect, useRef } from 'react'
import { format } from 'date-fns'
import {
  AgentConversationImportResult,
  AgentConversationState,
  DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT,
  WatchedProject
} from '@shared/nexus-api'

interface AgentConversationsPanelProps {
  id: string
  project: WatchedProject
  agentConversations: AgentConversationState | null
  setAgentConversations: (state: AgentConversationState | null) => void
  conversationReportPromptDraft: string
  setConversationReportPromptDraft: (prompt: string) => void
  conversationReportPromptDirtyRef: React.MutableRefObject<boolean>
}

export function AgentConversationsPanel({
  id,
  project,
  agentConversations,
  setAgentConversations,
  conversationReportPromptDraft,
  setConversationReportPromptDraft,
  conversationReportPromptDirtyRef
}: AgentConversationsPanelProps) {
  const [agentConversationBusy, setAgentConversationBusy] = useState(false)
  const [agentConversationError, setAgentConversationError] = useState<string | null>(null)
  const [agentConversationNotice, setAgentConversationNotice] = useState<string | null>(null)
  const [agentConversationImportResult, setAgentConversationImportResult] =
    useState<AgentConversationImportResult | null>(null)
  const [selectedAgentConversationId, setSelectedAgentConversationId] = useState<string | null>(
    null
  )
  const [selectedConversationReportId, setSelectedConversationReportId] = useState<string | null>(
    null
  )
  const [conversationReportContextMenu, setConversationReportContextMenu] = useState<{
    reportId: string
    x: number
    y: number
  } | null>(null)
  const conversationReportAnnotationInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [conversationReportAnnotationDrafts, setConversationReportAnnotationDrafts] = useState<
    Record<string, string>
  >({})
  const [conversationReportAnnotationBusy, setConversationReportAnnotationBusy] = useState<
    string | null
  >(null)
  const [conversationReportPromptDirty, setConversationReportPromptDirty] = useState(false)
  const [conversationReportPromptSaving, setConversationReportPromptSaving] = useState(false)
  const [conversationReportPromptNotice, setConversationReportPromptNotice] = useState<
    string | null
  >(null)

  useEffect(() => {
    const conversations = agentConversations?.conversations ?? []
    setSelectedAgentConversationId((current) =>
      current && conversations.some((conversation) => conversation.id === current)
        ? current
        : conversations[0]?.id || null
    )
    const reports = agentConversations?.reportHistory ?? []
    setSelectedConversationReportId((current) =>
      current && reports.some((entry) => entry.report.reportId === current)
        ? current
        : reports[0]?.report.reportId || null
    )
  }, [agentConversations])

  useEffect(() => {
    if (!conversationReportContextMenu) return
    const close = () => setConversationReportContextMenu(null)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', escape)
    }
  }, [conversationReportContextMenu])

  const refreshAgentConversations = async () => {
    if (!id) return
    const result = await window.nexusAPI.getAgentConversations(id)
    if (!result.ok) throw new Error(result.error)
    setAgentConversations(result.value)
  }

  const addAgentConversationFolder = async () => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.addAgentConversationSource(id)
      if (!result.ok) throw new Error(result.error)
      if (result.value) setAgentConversationImportResult(result.value)
      await refreshAgentConversations()
      if (result.value?.errors.length) {
        setAgentConversationError(result.value.errors.join('\n'))
      }
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not add an agent conversation folder'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const importAgentConversations = async () => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.importAgentConversations(id)
      if (!result.ok) throw new Error(result.error)
      setAgentConversationImportResult(result.value)
      await refreshAgentConversations()
      if (result.value.errors.length) setAgentConversationError(result.value.errors.join('\n'))
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not import conversations'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const removeAgentConversationFolder = async (folderPath: string) => {
    if (!id) return
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.removeAgentConversationSource(id, folderPath)
      if (!result.ok) throw new Error(result.error)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(error instanceof Error ? error.message : 'Could not remove folder')
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const generateAgentConversationReport = async () => {
    if (!id) return
    if (conversationReportPromptDirty) {
      setAgentConversationError('Save the current report prompt before generating a report.')
      return
    }
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.generateAgentConversationReport(id)
      if (!result.ok) throw new Error(result.error)
      setSelectedConversationReportId(result.value.reportId || null)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not generate conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const deleteAgentConversationReport = async (reportId: string) => {
    if (!id) return
    if (!confirm('Delete this saved report and its annotations?')) return
    setConversationReportContextMenu(null)
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.deleteAgentConversationReport(id, reportId)
      if (!result.ok) throw new Error(result.error)
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not delete the conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const exportAgentConversationReport = async (reportId: string) => {
    if (!id) return
    setConversationReportContextMenu(null)
    setAgentConversationBusy(true)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.exportAgentConversationReport(id, reportId)
      if (!result.ok) throw new Error(result.error)
      if (result.value) setAgentConversationNotice('Report exported')
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not export the conversation report'
      )
    } finally {
      setAgentConversationBusy(false)
    }
  }

  const focusConversationReportAnnotation = (reportId: string) => {
    setSelectedConversationReportId(reportId)
    setConversationReportContextMenu(null)
    window.setTimeout(() => conversationReportAnnotationInputRef.current?.focus(), 0)
  }

  const saveAgentConversationReportPrompt = async () => {
    const prompt = conversationReportPromptDraft.trim()
    if (!prompt) {
      setAgentConversationError('Enter a report prompt before saving it.')
      return
    }
    setConversationReportPromptSaving(true)
    setAgentConversationError(null)
    setConversationReportPromptNotice(null)
    try {
      const result = await window.nexusAPI.updateConfig({
        ai: { agentConversationReportPrompt: prompt }
      })
      if (!result.ok) throw new Error(result.error)
      setConversationReportPromptDraft(
        result.value.ai.agentConversationReportPrompt || DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT
      )
      conversationReportPromptDirtyRef.current = false
      setConversationReportPromptDirty(false)
      setConversationReportPromptNotice('Saved')
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not save the report prompt'
      )
    } finally {
      setConversationReportPromptSaving(false)
    }
  }

  const updateAgentConversationReportPrompt = (value: string) => {
    conversationReportPromptDirtyRef.current = true
    setConversationReportPromptDirty(true)
    setConversationReportPromptNotice(null)
    setConversationReportPromptDraft(value)
  }

  const annotateAgentConversationReport = async (reportId: string) => {
    if (!id) return
    const annotation = conversationReportAnnotationDrafts[reportId]?.trim() || ''
    if (!annotation) {
      setAgentConversationError('Enter an annotation before sending it to the AI.')
      return
    }
    setConversationReportAnnotationBusy(reportId)
    setAgentConversationError(null)
    try {
      const result = await window.nexusAPI.annotateAgentConversationReport(id, reportId, annotation)
      if (!result.ok) throw new Error(result.error)
      setConversationReportAnnotationDrafts((current) => ({ ...current, [reportId]: '' }))
      await refreshAgentConversations()
    } catch (error) {
      setAgentConversationError(
        error instanceof Error ? error.message : 'Could not send the annotation to the AI'
      )
    } finally {
      setConversationReportAnnotationBusy(null)
    }
  }

  const reportHistory = agentConversations?.reportHistory ?? []
  const selectedReportEntry =
    reportHistory.find((entry) => entry.report.reportId === selectedConversationReportId) ??
    reportHistory[0] ??
    null
  const selectedReport = selectedReportEntry?.report ?? null
  const selectedReportAnnotations = selectedReportEntry?.annotations ?? []

  return (
    <>
      <div className="nexus-project-detail-card nexus-conversations-card">
        <div className="nexus-knowledge-toolbar">
          <div>
            <h2>Imported agent sessions</h2>
            <p>
              {agentConversations?.conversations.length ?? 0} conversations ·{' '}
              {agentConversations?.sources.length ?? 0} folders · project match: {project.name}
            </p>
          </div>
          <div className="nexus-knowledge-toolbar-actions">
            <button
              className="nexus-project-detail-btn-primary"
              disabled={agentConversationBusy}
              onClick={() => void addAgentConversationFolder()}
            >
              Add watch folder
            </button>
            <button
              disabled={agentConversationBusy || !(agentConversations?.sources.length ?? 0)}
              onClick={() => void importAgentConversations()}
            >
              {agentConversationBusy ? 'Importing…' : 'Import now'}
            </button>
            <button
              disabled={
                agentConversationBusy ||
                conversationReportPromptDirty ||
                !(agentConversations?.conversations.length ?? 0)
              }
              onClick={() => void generateAgentConversationReport()}
            >
              {agentConversationBusy ? 'Working…' : 'Generate AI report'}
            </button>
          </div>
        </div>
        <section className="nexus-conversation-prompt" aria-label="AI report prompt editor">
          <div className="nexus-conversation-prompt-heading">
            <div>
              <h3>Report system prompt</h3>
              <p>
                This prompt is sent as the system message to Nexus AI exactly as saved. The imported
                session transcripts are sent separately as report evidence.
              </p>
            </div>
            {conversationReportPromptDirty && <span>Unsaved changes</span>}
            {!conversationReportPromptDirty && conversationReportPromptNotice && (
              <span>{conversationReportPromptNotice}</span>
            )}
          </div>
          <textarea
            aria-label="AI report prompt"
            value={conversationReportPromptDraft}
            onChange={(event) => updateAgentConversationReportPrompt(event.target.value)}
            disabled={conversationReportPromptSaving}
            spellCheck
          />
          <div className="nexus-conversation-prompt-actions">
            <small>
              Write the system instructions you want Nexus AI to follow when generating the report.
            </small>
            <button
              className="nexus-project-detail-btn-primary"
              disabled={
                conversationReportPromptSaving ||
                !conversationReportPromptDraft.trim() ||
                !conversationReportPromptDirty
              }
              onClick={() => void saveAgentConversationReportPrompt()}
            >
              {conversationReportPromptSaving ? 'Saving…' : 'Save prompt'}
            </button>
          </div>
        </section>
        <p className="nexus-knowledge-safety">
          Add a Codex or Claude sessions folder, then scan it from this screen. Codex files are
          matched to a registered Nexus project by their session working directory. Unmatched or
          ambiguous files are rejected and shown below; Nexus never guesses or modifies source
          files.
        </p>
        {agentConversationImportResult && (
          <div className="nexus-conversation-import-result" role="status">
            <strong>Last scan:</strong> {agentConversationImportResult.scanned} scanned ·{' '}
            {agentConversationImportResult.imported} imported ·{' '}
            {agentConversationImportResult.skipped} rejected or skipped
          </div>
        )}
        {agentConversationError && (
          <pre className="nexus-project-tasks-error">{agentConversationError}</pre>
        )}
        <details className="nexus-knowledge-ignores" open>
          <summary>
            Watched conversation folders ({agentConversations?.sources.length ?? 0})
          </summary>
          {agentConversations?.sources.length ? (
            <ul>
              {agentConversations.sources.map((source) => (
                <li key={source.path}>
                  <span title={source.path}>
                    …{source.path.split(/[\\/]/).filter(Boolean).pop() || source.path}
                  </span>
                  <button
                    disabled={agentConversationBusy}
                    onClick={() => void removeAgentConversationFolder(source.path)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Add your Codex or Claude sessions folder to begin importing.</p>
          )}
        </details>
        <section className="nexus-conversation-files" aria-label="Imported session files">
          <div className="nexus-conversation-browser-heading">
            <div>
              <h3>Imported session files</h3>
              <p>Select a file to keep the browser compact while reviewing the imported set.</p>
            </div>
            <span>{agentConversations?.conversations.length ?? 0} files</span>
          </div>
          <div
            className="nexus-conversation-file-list"
            role="listbox"
            aria-label="Imported agent session files"
          >
            {agentConversations?.conversations.map((conversation) => (
              <button
                type="button"
                className={`nexus-conversation-file-item${
                  selectedAgentConversationId === conversation.id ? ' selected' : ''
                }`}
                key={conversation.id}
                role="option"
                aria-selected={selectedAgentConversationId === conversation.id}
                onClick={() => setSelectedAgentConversationId(conversation.id)}
                title={conversation.sourceFile}
              >
                <strong>{conversation.title}</strong>
                <span>
                  {conversation.sourceFile.split(/[\\/]/).filter(Boolean).pop() ||
                    conversation.sourceFile}
                </span>
                <small>
                  {conversation.provider} · {conversation.messageCount} messages
                </small>
              </button>
            ))}
            {!agentConversations?.conversations.length && (
              <p>No sessions imported yet. Select a folder, then use Import now.</p>
            )}
          </div>
        </section>
        <section className="nexus-conversation-reports" aria-label="Conversation report history">
          <div className="nexus-conversation-reports-heading">
            <div>
              <h3>Report history</h3>
              <p>
                Generate a report above, then annotate any report and send the note back to the AI.
              </p>
            </div>
            <span>{agentConversationNotice || `${reportHistory.length} saved`}</span>
          </div>
          <div className="nexus-conversation-report-browser">
            <div
              className="nexus-conversation-report-list"
              role="listbox"
              aria-label="Saved conversation reports"
            >
              {reportHistory.map(({ report }) => {
                const reportId = report.reportId as string
                return (
                  <button
                    type="button"
                    className={`nexus-conversation-report-item${
                      selectedReport?.reportId === reportId ? ' selected' : ''
                    }`}
                    key={reportId}
                    role="option"
                    aria-selected={selectedReport?.reportId === reportId}
                    onClick={() => setSelectedConversationReportId(reportId)}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      setSelectedConversationReportId(reportId)
                      setConversationReportContextMenu({
                        reportId,
                        x: event.clientX,
                        y: event.clientY
                      })
                    }}
                  >
                    <strong>{format(new Date(report.generatedAt), 'PPpp')}</strong>
                    <span>
                      {report.provider} · {report.model}
                    </span>
                    <small>{report.summary.replace(/\s+/g, ' ').slice(0, 120)}</small>
                  </button>
                )
              })}
              {!reportHistory.length && <p>No saved reports yet.</p>}
            </div>
            {selectedReport ? (
              <article className="nexus-conversation-report">
                <header>
                  <div>
                    <h3>AI report</h3>
                    <small>{format(new Date(selectedReport.generatedAt), 'PPpp')}</small>
                  </div>
                  <span>
                    {selectedReport.provider} · {selectedReport.model}
                  </span>
                </header>
                <p>{selectedReport.summary}</p>
                {(
                  [
                    ['Decisions', selectedReport.decisions],
                    ['Open questions', selectedReport.openQuestions],
                    ['Suggested tasks', selectedReport.suggestedTasks],
                    ['Warnings', selectedReport.warnings]
                  ] as [string, string[]][]
                ).map(([label, items]) =>
                  items.length ? (
                    <div key={label}>
                      <h4>{label}</h4>
                      <ul>
                        {items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null
                )}
                {selectedReportAnnotations.map((annotation) => (
                  <div className="nexus-conversation-annotation" key={annotation.id}>
                    <strong>Annotation</strong>
                    <p>{annotation.text}</p>
                    {annotation.aiResponse && (
                      <div>
                        <strong>AI response</strong>
                        <p>{annotation.aiResponse}</p>
                      </div>
                    )}
                  </div>
                ))}
                {selectedReport.reportId && (
                  <div className="nexus-conversation-annotation-compose">
                    <label htmlFor={`conversation-annotation-${selectedReport.reportId}`}>
                      Add an annotation for the AI
                    </label>
                    <textarea
                      ref={conversationReportAnnotationInputRef}
                      id={`conversation-annotation-${selectedReport.reportId}`}
                      value={conversationReportAnnotationDrafts[selectedReport.reportId] || ''}
                      onChange={(event) =>
                        setConversationReportAnnotationDrafts((current) => ({
                          ...current,
                          [selectedReport.reportId as string]: event.target.value
                        }))
                      }
                      placeholder="Correct a detail, ask a follow-up, or add context…"
                    />
                    <button
                      className="nexus-project-detail-btn-primary"
                      disabled={conversationReportAnnotationBusy === selectedReport.reportId}
                      onClick={() =>
                        void annotateAgentConversationReport(selectedReport.reportId as string)
                      }
                    >
                      {conversationReportAnnotationBusy === selectedReport.reportId
                        ? 'Sending…'
                        : 'Send annotation to AI'}
                    </button>
                  </div>
                )}
              </article>
            ) : agentConversations?.latestReport ? (
              <article className="nexus-conversation-report">
                <h3>Latest report</h3>
                <p>{agentConversations.latestReport.summary}</p>
                <p className="nexus-knowledge-safety">
                  This report predates report history. Generate a new report to enable annotations.
                </p>
              </article>
            ) : (
              <p className="nexus-conversation-report-empty">
                Select a saved report to view it here.
              </p>
            )}
          </div>
        </section>
      </div>

      {conversationReportContextMenu && (
        <div
          className="nexus-agent-task-menu nexus-conversation-report-menu"
          role="menu"
          style={{
            left: Math.min(conversationReportContextMenu.x, window.innerWidth - 255),
            top: Math.min(conversationReportContextMenu.y, window.innerHeight - 165)
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            disabled={agentConversationBusy}
            onClick={() =>
              focusConversationReportAnnotation(conversationReportContextMenu.reportId)
            }
          >
            Annotate report
          </button>
          <button
            disabled={agentConversationBusy || conversationReportPromptDirty}
            onClick={() => {
              setConversationReportContextMenu(null)
              void generateAgentConversationReport()
            }}
          >
            Regenerate with current prompt
          </button>
          <button
            disabled={agentConversationBusy}
            onClick={() =>
              void exportAgentConversationReport(conversationReportContextMenu.reportId)
            }
          >
            Export report…
          </button>
          <div className="separator" />
          <button
            className="danger"
            disabled={agentConversationBusy}
            onClick={() =>
              void deleteAgentConversationReport(conversationReportContextMenu.reportId)
            }
          >
            Delete report
          </button>
        </div>
      )}
    </>
  )
}
