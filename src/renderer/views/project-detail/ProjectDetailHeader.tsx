import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import type { GitProjectState, HarnessProjectState, RendererProject } from '@shared/nexus-api'
import { projectFolder } from '@shared/project-folder'

interface ProjectDetailHeaderProps {
  project: RendererProject
  gitState: GitProjectState | null
  harnessState: HarnessProjectState | null
}

/**
 * Identity and live state for the project being viewed.
 *
 * This view previously opened with no header at all: the project's name
 * appeared nowhere except inside a workspace dropdown's option label, and
 * nothing on screen said which branch you were looking at, whether the tree was
 * dirty, or whether an agent was running in it. All of it was already loaded by
 * useProjectDetailData and simply never rendered.
 *
 * It shares a row with the tab nav rather than adding one, since the tab row
 * was two buttons on an otherwise empty 45px band.
 */
export function ProjectDetailHeader({ project, gitState, harnessState }: ProjectDetailHeaderProps) {
  const tree = gitState?.workingTreeStatus
  const dirty = tree ? tree.modified + tree.untracked + tree.staged + tree.conflicted : 0
  const activeSessions = harnessState?.activeSessions.length ?? 0
  const reviewSessions = harnessState?.reviewSessions.length ?? 0
  const pendingQuestions =
    harnessState?.questions.filter((question) => question.status === 'pending').length ?? 0
  const lastCommit = gitState?.lastCommit
  // The folder parts (branch, tree, last commit) belong to a linked folder only (D4).
  const folder = projectFolder(project)

  return (
    <div className="nexus-project-header">
      <span
        className="nexus-project-header-dot"
        style={{ background: project.color || 'var(--color-accent)' }}
      />
      <h1 className="nexus-project-header-name" title={folder ?? undefined}>
        {project.name}
      </h1>

      {folder === null ? null : gitState?.isGitRepo ? (
        <>
          <span className="nexus-project-header-branch" title="Current branch">
            ⑂ {gitState.currentBranch ?? 'detached'}
          </span>
          {/* Each count carries its own colour so a conflicted tree cannot be
              mistaken for a merely modified one at a glance. */}
          {dirty === 0 ? (
            <span className="nexus-project-header-clean">clean</span>
          ) : (
            <span className="nexus-project-header-tree">
              {tree!.staged > 0 && (
                <span className="is-staged" title={`${tree!.staged} staged`}>
                  ●{tree!.staged}
                </span>
              )}
              {tree!.modified > 0 && (
                <span className="is-modified" title={`${tree!.modified} modified`}>
                  ~{tree!.modified}
                </span>
              )}
              {tree!.untracked > 0 && (
                <span className="is-untracked" title={`${tree!.untracked} untracked`}>
                  ?{tree!.untracked}
                </span>
              )}
              {tree!.conflicted > 0 && (
                <span className="is-conflicted" title={`${tree!.conflicted} conflicted`}>
                  !{tree!.conflicted}
                </span>
              )}
            </span>
          )}
          {lastCommit && (
            <span
              className="nexus-project-header-commit"
              title={`${lastCommit.abbreviatedHash} — ${lastCommit.message} (${lastCommit.author})`}
            >
              {formatDistanceToNow(new Date(lastCommit.date), { addSuffix: true })}
            </span>
          )}
        </>
      ) : (
        <span className="nexus-project-header-clean">not a git repository</span>
      )}

      <span className="nexus-project-header-spacer" />

      {activeSessions > 0 && (
        <span className="nexus-project-header-badge is-active" title="Agent sessions running now">
          {activeSessions} running
        </span>
      )}
      {reviewSessions > 0 && (
        <span
          className="nexus-project-header-badge is-review"
          title="Finished agent workspaces waiting for a merge or discard decision"
        >
          {reviewSessions} to review
        </span>
      )}
      {pendingQuestions > 0 && (
        <span
          className="nexus-project-header-badge is-question"
          title="Agent questions waiting on a human answer"
        >
          {pendingQuestions} asked
        </span>
      )}
    </div>
  )
}
