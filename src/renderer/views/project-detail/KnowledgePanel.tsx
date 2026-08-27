import React, { useState } from 'react'
import {
  ProjectKnowledgeDocument,
  ProjectKnowledgeIgnore,
  ProjectKnowledgeState
} from '@shared/nexus-api'

interface KnowledgePanelProps {
  id: string
  knowledge: ProjectKnowledgeState | null
  setKnowledge: React.Dispatch<React.SetStateAction<ProjectKnowledgeState | null>>
  knowledgeIgnores: ProjectKnowledgeIgnore[]
  setKnowledgeIgnores: React.Dispatch<React.SetStateAction<ProjectKnowledgeIgnore[]>>
  knowledgeBusy: boolean
  setKnowledgeBusy: (busy: boolean) => void
  knowledgeError: string | null
  setKnowledgeError: (error: string | null) => void
}

export function KnowledgePanel({
  id,
  knowledge,
  setKnowledge,
  knowledgeIgnores,
  setKnowledgeIgnores,
  knowledgeBusy,
  setKnowledgeBusy,
  knowledgeError,
  setKnowledgeError
}: KnowledgePanelProps) {
  const [selectedKnowledgeId, setSelectedKnowledgeId] = useState<string | null>(null)
  const [knowledgeFeedback, setKnowledgeFeedback] = useState('')
  const [ignoreKnowledgeTarget, setIgnoreKnowledgeTarget] =
    useState<ProjectKnowledgeDocument | null>(null)
  const [showClearKnowledgeConfirm, setShowClearKnowledgeConfirm] = useState(false)

  const pendingDocuments =
    knowledge?.documents.filter((item) => item.status === 'needs-review') ?? []
  const reviewedDocuments =
    knowledge?.documents.filter((item) => item.status !== 'needs-review') ?? []

  const selected =
    knowledge?.documents.find((item) => item.id === selectedKnowledgeId) ?? pendingDocuments[0]

  const addKnowledgeFolder = async () => {
    if (!id) return
    if (typeof window.nexusAPI.addProjectKnowledgeFolder !== 'function') {
      setKnowledgeError(
        'Nexus was updated while this window was open. Fully restart the desktop app to add document folders.'
      )
      return
    }
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.addProjectKnowledgeFolder(id)
      if (!result.ok) throw new Error(result.error)
      if (!result.value) return
      const refreshed = await window.nexusAPI.getProjectKnowledge(id)
      if (refreshed.ok) setKnowledge(refreshed.value)
      if (result.value.errors.length)
        setKnowledgeError(
          `${result.value.indexed} documents indexed; ${result.value.errors.length} could not be read.`
        )
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not add document folder')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const removeKnowledgeFolder = async (folderPath: string) => {
    if (!id || typeof window.nexusAPI.removeProjectKnowledgeFolder !== 'function') return
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.removeProjectKnowledgeFolder(id, folderPath)
      if (!result.ok) throw new Error(result.error)
      const refreshed = await window.nexusAPI.getProjectKnowledge(id)
      if (refreshed.ok) setKnowledge(refreshed.value)
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not remove document folder')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const clearProjectKnowledge = async () => {
    if (!id || typeof window.nexusAPI.clearProjectKnowledge !== 'function') return
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.clearProjectKnowledge(id)
      if (!result.ok) throw new Error(result.error)
      setKnowledge({
        documents: [],
        folders: [],
        lastScanAt: null,
        summary: knowledge?.summary ?? null
      })
      setKnowledgeIgnores([])
      setSelectedKnowledgeId(null)
      setKnowledgeFeedback('')
      setShowClearKnowledgeConfirm(false)
    } catch (error) {
      setKnowledgeError(
        error instanceof Error ? error.message : 'Could not reset document tracking'
      )
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const reviewKnowledge = async (
    document: ProjectKnowledgeDocument,
    status: ProjectKnowledgeDocument['status']
  ) => {
    if (!id) return
    if (typeof window.nexusAPI.updateProjectKnowledge !== 'function') {
      setKnowledgeError('Fully restart Nexus to load the updated Knowledge controls.')
      return
    }
    const result = await window.nexusAPI.updateProjectKnowledge(id, document.id, {
      status,
      feedback: knowledgeFeedback
    })
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledge((current) =>
      current
        ? {
            ...current,
            documents: current.documents.map((item) =>
              item.id === result.value.id ? result.value : item
            )
          }
        : current
    )
  }

  const copyEngineeringPrompt = async (document: ProjectKnowledgeDocument) => {
    if (!id) return
    if (typeof window.nexusAPI.generateKnowledgePrompt !== 'function') {
      setKnowledgeError('Fully restart Nexus to load engineering prompt generation.')
      return
    }
    const result = await window.nexusAPI.generateKnowledgePrompt(id, document.id)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    const copied = await window.nexusAPI.copyText(result.value)
    if (!copied.ok) setKnowledgeError(copied.error)
  }

  const regenerateKnowledge = async (document: ProjectKnowledgeDocument) => {
    if (!id) return
    if (typeof window.nexusAPI.regenerateProjectKnowledge !== 'function') {
      setKnowledgeError('Fully restart Nexus to load AI knowledge regeneration.')
      return
    }
    setKnowledgeBusy(true)
    setKnowledgeError(null)
    try {
      const result = await window.nexusAPI.regenerateProjectKnowledge(
        id,
        document.id,
        knowledgeFeedback
      )
      if (!result.ok) throw new Error(result.error)
      setKnowledge((current) =>
        current
          ? {
              ...current,
              documents: current.documents.map((item) =>
                item.id === result.value.id ? result.value : item
              )
            }
          : current
      )
    } catch (error) {
      setKnowledgeError(error instanceof Error ? error.message : 'Could not regenerate knowledge')
    } finally {
      setKnowledgeBusy(false)
    }
  }

  const confirmIgnoreKnowledge = async () => {
    if (!id || !ignoreKnowledgeTarget) return
    if (typeof window.nexusAPI.ignoreProjectKnowledgeFile !== 'function') {
      setKnowledgeError('Fully restart Nexus to load permanent Knowledge ignores.')
      return
    }
    setKnowledgeBusy(true)
    const result = await window.nexusAPI.ignoreProjectKnowledgeFile(id, ignoreKnowledgeTarget.id)
    setKnowledgeBusy(false)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledgeIgnores((current) =>
      [
        ...current.filter((item) => item.relativePath !== result.value.relativePath),
        result.value
      ].sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    )
    setKnowledge((current) =>
      current
        ? {
            ...current,
            documents: current.documents.filter((item) => item.id !== ignoreKnowledgeTarget.id)
          }
        : current
    )
    setSelectedKnowledgeId(null)
    setIgnoreKnowledgeTarget(null)
  }

  const restoreKnowledgeFile = async (relativePath: string) => {
    if (!id || typeof window.nexusAPI.restoreProjectKnowledgeFile !== 'function') return
    const result = await window.nexusAPI.restoreProjectKnowledgeFile(id, relativePath)
    if (!result.ok) {
      setKnowledgeError(result.error)
      return
    }
    setKnowledgeIgnores((current) => current.filter((item) => item.relativePath !== relativePath))
  }

  return (
    <>
      <div className="nexus-project-detail-card nexus-knowledge-card">
        <div className="nexus-knowledge-toolbar">
          <div>
            <h2>Project documents</h2>
            <p>{knowledge?.documents.length ?? 0} indexed · text/document formats only</p>
          </div>
          <div className="nexus-knowledge-toolbar-actions">
            <button
              className={`nexus-project-detail-btn-primary${knowledgeBusy ? ' busy' : ''}`}
              disabled={knowledgeBusy}
              onClick={() => void addKnowledgeFolder()}
            >
              {knowledgeBusy ? 'Adding…' : 'Add folder'}
            </button>
            <button
              className="nexus-knowledge-reset-button"
              disabled={
                knowledgeBusy ||
                !(
                  knowledge?.documents.length ||
                  knowledge?.folders.length ||
                  knowledgeIgnores.length
                )
              }
              onClick={() => setShowClearKnowledgeConfirm(true)}
            >
              Reset tracking…
            </button>
          </div>
        </div>
        <p className="nexus-knowledge-safety">
          Reads MD, MDX, TXT, CSV, TSV, PDF, RST and AsciiDoc up to 5 MB. Folders are scanned
          non-recursively every 15 minutes. Code, styles, dependencies, build output and symlinks
          are excluded.
        </p>
        {knowledgeError && <div className="nexus-project-tasks-error">{knowledgeError}</div>}
        <details className="nexus-knowledge-ignores" open>
          <summary>Watched folders ({knowledge?.folders.length ?? 0})</summary>
          {knowledge?.folders.length ? (
            <ul>
              {knowledge.folders.map((folder) => (
                <li key={folder.path}>
                  <span>{folder.path}</span>
                  <button
                    disabled={knowledgeBusy}
                    onClick={() => void removeKnowledgeFolder(folder.path)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Add a folder to begin indexing its documents.</p>
          )}
        </details>
        <div className="nexus-knowledge-browser">
          <nav className="nexus-knowledge-files" aria-label="Indexed project documents">
            {pendingDocuments.map((item) => (
              <button
                key={item.id}
                className={selected?.id === item.id ? 'active' : ''}
                onClick={() => {
                  setSelectedKnowledgeId(item.id)
                  setKnowledgeFeedback(item.feedback)
                }}
              >
                <span>{item.relativePath}</span>
                <small>{item.status}</small>
              </button>
            ))}
            {!knowledge?.documents.length && <p>No documents indexed yet.</p>}
            {!!knowledge?.documents.length && !pendingDocuments.length && (
              <p>Nothing pending review.</p>
            )}
            {!!reviewedDocuments.length && (
              <details className="nexus-knowledge-reviewed">
                <summary>Reviewed ({reviewedDocuments.length})</summary>
                {reviewedDocuments.map((item) => (
                  <button
                    key={item.id}
                    className={selected?.id === item.id ? 'active' : ''}
                    onClick={() => {
                      setSelectedKnowledgeId(item.id)
                      setKnowledgeFeedback(item.feedback)
                    }}
                  >
                    <span>{item.relativePath}</span>
                    <small>{item.status}</small>
                  </button>
                ))}
              </details>
            )}
          </nav>
          <section className="nexus-knowledge-viewer">
            {selected ? (
              <>
                <header>
                  <div>
                    <h3>{selected.title}</h3>
                    <small>
                      {selected.relativePath} · {(selected.sizeBytes / 1024).toFixed(1)} KB
                    </small>
                  </div>
                  <span className={`nexus-knowledge-status ${selected.status}`}>
                    {selected.status}
                  </span>
                </header>
                <pre>{selected.content}</pre>
                <label>
                  Tell Nexus what to change or remember
                  <textarea
                    value={knowledgeFeedback}
                    onChange={(event) => setKnowledgeFeedback(event.target.value)}
                    placeholder="This idea is wrong because… / Keep this, but remove…"
                  />
                </label>
                <div className="nexus-knowledge-actions">
                  <button onClick={() => void reviewKnowledge(selected, 'rejected')}>Reject</button>
                  <button onClick={() => void reviewKnowledge(selected, 'needs-review')}>
                    Save feedback
                  </button>
                  <button onClick={() => void reviewKnowledge(selected, 'accepted')}>Accept</button>
                  <button
                    className="btn-ai"
                    disabled={knowledgeBusy || !knowledgeFeedback.trim()}
                    onClick={() => void regenerateKnowledge(selected)}
                  >
                    {knowledgeBusy ? 'Regenerating…' : 'Regenerate with feedback'}
                  </button>
                  <button
                    className="nexus-project-detail-btn-primary"
                    onClick={() => void copyEngineeringPrompt(selected)}
                  >
                    Copy engineering prompt
                  </button>
                  <button
                    className="nexus-knowledge-ignore-button"
                    onClick={() => setIgnoreKnowledgeTarget(selected)}
                  >
                    Ignore file...
                  </button>
                </div>
              </>
            ) : (
              <p>Select a document to review it.</p>
            )}
          </section>
        </div>
        <details className="nexus-knowledge-ignores">
          <summary>Ignored files ({knowledgeIgnores.length})</summary>
          {knowledgeIgnores.length ? (
            <ul>
              {knowledgeIgnores.map((item) => (
                <li key={item.relativePath}>
                  <span>{item.relativePath}</span>
                  <button onClick={() => void restoreKnowledgeFile(item.relativePath)}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No files are permanently ignored.</p>
          )}
        </details>
      </div>

      {ignoreKnowledgeTarget && (
        <div
          className="nexus-project-detail-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !knowledgeBusy)
              setIgnoreKnowledgeTarget(null)
          }}
        >
          <div
            className="nexus-project-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ignore-knowledge-title"
          >
            <h2 id="ignore-knowledge-title">Ignore this file?</h2>
            <p>
              <strong>{ignoreKnowledgeTarget.relativePath}</strong> will be removed from Knowledge
              and skipped by every future scan. The source file will not be changed or deleted.
            </p>
            <p>You can restore it later from the ignored-files list.</p>
            <div className="nexus-project-detail-modal-actions">
              <button disabled={knowledgeBusy} onClick={() => setIgnoreKnowledgeTarget(null)}>
                Cancel
              </button>
              <button
                disabled={knowledgeBusy}
                className="nexus-harness-danger"
                onClick={() => void confirmIgnoreKnowledge()}
              >
                {knowledgeBusy ? 'Ignoring...' : 'Ignore forever'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showClearKnowledgeConfirm && (
        <div
          className="nexus-project-detail-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !knowledgeBusy)
              setShowClearKnowledgeConfirm(false)
          }}
        >
          <div
            className="nexus-project-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-knowledge-title"
          >
            <h2 id="clear-knowledge-title">Reset document tracking?</h2>
            <p>
              This clears all indexed documents, review statuses and feedback, ignored-file records,
              and watched folders for this project.
            </p>
            <p>Your source files and all other Nexus project data are unchanged.</p>
            <div className="nexus-project-detail-modal-actions">
              <button disabled={knowledgeBusy} onClick={() => setShowClearKnowledgeConfirm(false)}>
                Cancel
              </button>
              <button
                disabled={knowledgeBusy}
                className="nexus-harness-danger"
                onClick={() => void clearProjectKnowledge()}
              >
                {knowledgeBusy ? 'Resetting...' : 'Reset tracking'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
