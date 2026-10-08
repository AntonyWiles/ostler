import React, { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { AIProjectBrief, GitCommit, GitProjectState, RendererProject } from '@shared/nexus-api'
import { ProjectNotesChat } from '../../components/ProjectNotesChat'
import { GitDiffModal } from './GitDiffModal'
import { BranchGraphView } from './BranchGraphView'
import { DriftOverview } from './DriftOverview'
import { AutomationPromptCard } from './AutomationPromptCard'
import { ProjectBriefCard } from './ProjectBriefCard'
import { useFeatures } from '../../navigation/features'

interface OverviewPanelProps {
  id: string
  projectBrief: AIProjectBrief | null
  setProjectBrief: (brief: AIProjectBrief | null) => void
  gitState: GitProjectState | null
  recentCommits: GitCommit[]
  /** Whether a folder is linked: the drift and Git cards are about it (D4). */
  hasFolder: boolean
}

export function OverviewPanel({
  id,
  projectBrief,
  setProjectBrief,
  gitState,
  recentCommits,
  hasFolder
}: OverviewPanelProps) {
  const features = useFeatures()
  const [briefBusy, setBriefBusy] = useState(false)
  const [briefError, setBriefError] = useState<string | null>(null)
  const [expandedCommit, setExpandedCommit] = useState<string | null>(null)
  const [diffTarget, setDiffTarget] = useState<{ commitHash: string; filePath: string } | null>(
    null
  )
  const [diffContent, setDiffContent] = useState<string | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [showBranchGraph, setShowBranchGraph] = useState(false)

  /**
   * An AI brief is a snapshot, not a live read. A day-old one had been sitting
   * at the top of this page stating the project had no goals, milestones or
   * work items while the board showed thirty of them and every agent slot was
   * busy — stated as current fact, with only a quiet "generated N ago" to
   * betray it. Say so loudly instead.
   */
  const briefStale = projectBrief
    ? Date.now() - new Date(projectBrief.generatedAt).getTime() > 24 * 60 * 60 * 1000
    : false

  async function openFileDiff(commitHash: string, filePath: string) {
    setDiffTarget({ commitHash, filePath })
    setDiffContent(null)
    setDiffError(null)
    setDiffLoading(true)
    const result = await window.nexusAPI.getGitFileDiff(id, commitHash, filePath)
    if (result.ok) {
      setDiffContent(result.value)
    } else {
      setDiffError(result.error)
    }
    setDiffLoading(false)
  }

  return (
    <>
      <ProjectBriefCard projectId={id} />
      {features.ai && (
        <div className="nexus-project-detail-card nexus-project-summary">
          <div className="nexus-knowledge-toolbar">
            <div>
              <span className="nexus-project-task-kicker">
                LATEST AI SUMMARY
                {briefStale && <span className="nexus-brief-stale-badge">OUT OF DATE</span>}
              </span>
              <h2>{projectBrief?.headline ?? 'No project summary yet'}</h2>
            </div>
            <button
              className={`btn btn-secondary btn-ai${briefBusy ? ' busy' : ''}`}
              disabled={briefBusy}
              onClick={async () => {
                if (!id) return
                setBriefBusy(true)
                const result = await window.nexusAPI.generateAIProjectBrief(id)
                if (result.ok) setProjectBrief(result.value)
                else setBriefError(result.error)
                setBriefBusy(false)
              }}
            >
              {briefBusy
                ? projectBrief
                  ? 'Refreshing…'
                  : 'Generating…'
                : projectBrief
                  ? 'Refresh summary'
                  : 'Generate summary'}
            </button>
          </div>
          {briefError && (
            <p className="nexus-project-detail-error" role="alert">
              {briefError}
            </p>
          )}
          {projectBrief ? (
            <>
              <p>{projectBrief.summary}</p>
              {projectBrief.warnings.map((warning) => (
                <small key={warning}>{warning}</small>
              ))}
              <small>
                {briefStale ? (
                  <strong>
                    Written {formatDistanceToNow(new Date(projectBrief.generatedAt))} ago —
                    describes the project as it was then, not as it is now. Refresh before trusting
                    it.
                  </strong>
                ) : (
                  <>Generated {formatDistanceToNow(new Date(projectBrief.generatedAt))} ago</>
                )}{' '}
                · {projectBrief.model}
              </small>
            </>
          ) : (
            <p className="nexus-project-detail-empty">
              Generate an evidence-bounded summary from Nexus planning and agent records.
            </p>
          )}
        </div>
      )}

      {hasFolder && <DriftOverview projectId={id} />}

      {hasFolder && (
        <div className="nexus-project-detail-card">
          <div className="nexus-knowledge-toolbar">
            <h2>Git Status</h2>
            {gitState && gitState.isGitRepo && (
              <button
                className="btn btn-secondary"
                aria-pressed={showBranchGraph}
                onClick={() => setShowBranchGraph((v) => !v)}
              >
                {showBranchGraph ? 'Hide branch graph' : 'Show branch graph'}
              </button>
            )}
          </div>
          {gitState && gitState.isGitRepo ? (
            <div className="nexus-project-detail-git">
              <div className="nexus-project-detail-git-branch">
                <span className="nexus-project-detail-icon">ᚠ</span>{' '}
                {gitState.currentBranch || 'N/A'}
              </div>

              {showBranchGraph && <BranchGraphView projectId={id} />}

              <div className="nexus-project-detail-git-stats">
                <div className="nexus-project-detail-git-stat">
                  <span className="label">Modified</span>
                  <span
                    className={`value ${gitState.workingTreeStatus.modified > 0 ? 'warning' : ''}`}
                  >
                    {gitState.workingTreeStatus.modified}
                  </span>
                </div>
                <div className="nexus-project-detail-git-stat">
                  <span className="label">Untracked</span>
                  <span
                    className={`value ${gitState.workingTreeStatus.untracked > 0 ? 'info' : ''}`}
                  >
                    {gitState.workingTreeStatus.untracked}
                  </span>
                </div>
                <div className="nexus-project-detail-git-stat">
                  <span className="label">Staged</span>
                  <span
                    className={`value ${gitState.workingTreeStatus.staged > 0 ? 'success' : ''}`}
                  >
                    {gitState.workingTreeStatus.staged}
                  </span>
                </div>
                <div className="nexus-project-detail-git-stat">
                  <span className="label">Conflicted</span>
                  <span
                    className={`value ${gitState.workingTreeStatus.conflicted > 0 ? 'danger' : ''}`}
                  >
                    {gitState.workingTreeStatus.conflicted}
                  </span>
                </div>
              </div>

              {recentCommits.length > 0 && (
                <div className="nexus-project-detail-commits">
                  <h3>Recent Commits</h3>
                  <ul className="nexus-project-detail-commit-list">
                    {recentCommits.map((c) => (
                      <li key={c.hash} className="nexus-project-detail-commit-item">
                        <button
                          type="button"
                          className="nexus-project-detail-commit-row"
                          onClick={() =>
                            setExpandedCommit(expandedCommit === c.hash ? null : c.hash)
                          }
                          aria-expanded={expandedCommit === c.hash}
                        >
                          <span className="nexus-project-detail-commit-hash">
                            {c.abbreviatedHash || c.hash.substring(0, 7)}
                          </span>
                          <span className="nexus-project-detail-commit-msg" title={c.message}>
                            {c.message}
                          </span>
                          <span className="nexus-project-detail-commit-time">
                            {c.date ? formatDistanceToNow(new Date(c.date)) + ' ago' : ''}
                          </span>
                        </button>
                        {expandedCommit === c.hash && (
                          <ul className="nexus-project-detail-commit-files">
                            {!c.changedFiles || c.changedFiles.length === 0 ? (
                              <li className="nexus-project-detail-empty">
                                No file list available.
                              </li>
                            ) : (
                              c.changedFiles.map((file) => (
                                <li key={file}>
                                  <button type="button" onClick={() => openFileDiff(c.hash, file)}>
                                    {file}
                                  </button>
                                </li>
                              ))
                            )}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="nexus-project-detail-empty">No Git repository detected.</p>
          )}
        </div>
      )}

      {diffTarget && (
        <GitDiffModal
          filePath={diffTarget.filePath}
          commitHash={diffTarget.commitHash}
          diff={diffContent}
          loading={diffLoading}
          error={diffError}
          onClose={() => setDiffTarget(null)}
        />
      )}
    </>
  )
}

export function OverviewRightColumn({
  project,
  refreshProjects
}: {
  project: RendererProject
  refreshProjects: () => void
}) {
  return (
    <>
      <div className="nexus-project-detail-card">
        <ProjectNotesChat
          projectId={project.id}
          projectName={project.name}
          onStatusSaved={refreshProjects}
        />
      </div>
      <AutomationPromptCard project={project} />
    </>
  )
}
