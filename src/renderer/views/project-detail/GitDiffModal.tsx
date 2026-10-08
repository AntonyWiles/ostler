import React from 'react'
import { ModalBackdrop } from '../../components/ModalBackdrop'

interface GitDiffModalProps {
  filePath: string
  commitHash: string
  diff: string | null
  loading: boolean
  error: string | null
  onClose: () => void
}

export function GitDiffModal({
  filePath,
  commitHash,
  diff,
  loading,
  error,
  onClose
}: GitDiffModalProps) {
  return (
    <ModalBackdrop className="nexus-project-task-editor-backdrop" onClose={onClose}>
      <section
        className="nexus-git-diff-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-diff-title"
      >
        <header>
          <div>
            <span className="nexus-project-task-kicker">Read-only changes</span>
            <h2 id="git-diff-title">{filePath}</h2>
            <p>{commitHash.substring(0, 7)}</p>
          </div>
          <button type="button" aria-label="Close diff view" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="nexus-git-diff-body">
          {loading && <p className="nexus-project-detail-empty">Loading diff…</p>}
          {!loading && error && <p className="nexus-project-detail-empty">{error}</p>}
          {!loading && !error && diff && <pre className="nexus-git-diff-content">{diff}</pre>}
          {!loading && !error && !diff && (
            <p className="nexus-project-detail-empty">No diff available for this file.</p>
          )}
        </div>
      </section>
    </ModalBackdrop>
  )
}
