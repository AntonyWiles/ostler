import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useProjectDetailData } from '../hooks/useProjectDetailData'
import { CodeWorkspaceRoot, ProjectDetailTab } from './project-detail/types'
import { ProjectDetailTabsNav } from './project-detail/ProjectDetailTabsNav'
import { ProjectDetailHeader } from './project-detail/ProjectDetailHeader'
import { OverviewPanel, OverviewRightColumn } from './project-detail/OverviewPanel'
import { CodePanel } from './project-detail/CodePanel'
import { LibraryPanel } from './project-detail/library/LibraryPanel'
import { projectFolder } from '@shared/project-folder'
import './ProjectDetailView.css'

/**
 * The per-project code workspace and overview. Planning owns agent execution,
 * so this view is only the two things that are genuinely per-project surfaces:
 * browsing files across session worktrees, and the project's own summary.
 */
export function ProjectDetailView() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const {
    refreshProjects,
    projectsLoading,
    project,
    gitState,
    recentCommits,
    harnessState,
    workspaceComparison,
    refreshWorkspaceComparison,
    projectBrief,
    setProjectBrief
  } = useProjectDetailData(id)

  // Planning can deep-link straight to a specific worktree in the Code tab.
  const [codeWorkspaceRoot, setCodeWorkspaceRoot] = useState<CodeWorkspaceRoot | null>(() => {
    const label = searchParams.get('rootLabel')
    const path = searchParams.get('rootPath')
    return label && path ? { label, path } : null
  })
  const [activeReconciliationRoot, setActiveReconciliationRoot] =
    useState<CodeWorkspaceRoot | null>(null)

  // The Code tab and the folder parts of the header and Overview are for a
  // linked folder only (D4); a project without one opens on Overview.
  const hasFolder = project ? projectFolder(project) !== null : false

  const requestedTab = useMemo<ProjectDetailTab>(() => {
    const requested = searchParams.get('tab')
    if (requested === 'overview' || requested === 'code' || requested === 'library')
      return requested
    if (requested === null) {
      // No tab in the URL yet -- reopen whichever tab was last used for this
      // project instead of always defaulting to Code.
      try {
        const remembered = id && localStorage.getItem(`nexus.lastTab.${id}`)
        if (remembered === 'overview' || remembered === 'code' || remembered === 'library')
          return remembered
      } catch {
        // localStorage unavailable -- fall through to the default below
      }
    }
    return 'code'
  }, [searchParams, id])
  const activeTab: ProjectDetailTab =
    requestedTab === 'code' && !hasFolder ? 'overview' : requestedTab

  // ?new= is consumed once: the Library opened its editor on mount, so drop it
  // from the URL to keep a later tab switch from starting another new item.
  useEffect(() => {
    if (activeTab !== 'library' || !searchParams.get('new')) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('new')
        return next
      },
      { replace: true }
    )
  }, [activeTab, searchParams, setSearchParams])

  const selectTab = (tab: ProjectDetailTab) => {
    try {
      if (id) localStorage.setItem(`nexus.lastTab.${id}`, tab)
    } catch {
      // ignore -- remembering the tab is a convenience, not required
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('tab', tab)
        return next
      },
      { replace: true }
    )
  }

  // The Code tab lists private control and every agent worktree, so it needs
  // the workspace comparison that Planning's task queue also reads.
  useEffect(() => {
    void refreshWorkspaceComparison()
  }, [id])

  useEffect(() => {
    if (!id) return
    let active = true
    void window.nexusAPI.getHumanControlReconciliation(id).then((result) => {
      if (!active || !result.ok) return
      setActiveReconciliationRoot(
        result.value.active && result.value.worktreePath
          ? { label: 'Human/control reconciliation', path: result.value.worktreePath }
          : null
      )
    })
    return () => {
      active = false
    }
  }, [id])

  const reviewSessions = harnessState?.reviewSessions ?? []

  const codeWorkspaceRoots = useMemo<CodeWorkspaceRoot[]>(() => {
    const roots: CodeWorkspaceRoot[] = []
    // A human/control reconciliation is an explicit, Nexus-owned scratch
    // workspace selected from Workspace Boundary. Keep it in the root list
    // while it is selected so the Code tab does not silently fall back to
    // private control before the user has finished resolving it.
    if (activeReconciliationRoot) {
      roots.push(activeReconciliationRoot)
    } else if (codeWorkspaceRoot?.label === 'Human/control reconciliation') {
      roots.push(codeWorkspaceRoot)
    }
    if (workspaceComparison?.controlPath) {
      roots.push({
        label: 'Nexus private control (default)',
        path: workspaceComparison.controlPath
      })
    }
    for (const session of harnessState?.activeSessions ?? []) {
      if (session.workspace?.worktreePath) {
        roots.push({
          label: `Agent: ${session.title} (${session.workspace.slotId})`,
          path: session.workspace.worktreePath
        })
      }
    }
    for (const session of reviewSessions) {
      if (session.workspace?.worktreePath) {
        roots.push({
          label: `Agent: ${session.title} (${session.workspace.slotId} · review)`,
          path: session.workspace.worktreePath
        })
      }
    }
    const folder = project ? projectFolder(project) : null
    if (project && folder) {
      roots.push({ label: `Human checkout: ${project.name}`, path: folder })
    }
    return roots
  }, [
    codeWorkspaceRoot,
    activeReconciliationRoot,
    harnessState?.activeSessions,
    project,
    reviewSessions,
    workspaceComparison?.controlPath
  ])

  const exitReconciliationWorkspace = useCallback(() => {
    setActiveReconciliationRoot(null)
    setCodeWorkspaceRoot((root) => (root?.label === 'Human/control reconciliation' ? null : root))
  }, [])

  if (projectsLoading) {
    return <div className="nexus-project-detail-loading">Loading project...</div>
  }

  if (!project) {
    return (
      <div className="nexus-project-detail-not-found">
        <h2>Project Not Found</h2>
        <p>The requested project does not exist or has been removed.</p>
        <button className="btn btn-secondary" onClick={() => navigate('/')}>
          Back to Planning
        </button>
      </div>
    )
  }

  return (
    <div className="nexus-project-detail">
      <div className="nexus-project-detail-bar">
        <ProjectDetailHeader project={project} gitState={gitState} harnessState={harnessState} />
        <ProjectDetailTabsNav activeTab={activeTab} selectTab={selectTab} hasFolder={hasFolder} />
      </div>

      <div className={`nexus-project-detail-grid nexus-project-detail-grid--${activeTab}`}>
        {activeTab === 'overview' && (
          <>
            <div className="nexus-project-detail-column">
              <OverviewPanel
                id={id!}
                projectBrief={projectBrief}
                setProjectBrief={setProjectBrief}
                gitState={gitState}
                recentCommits={recentCommits}
                hasFolder={hasFolder}
              />
            </div>
            <div className="nexus-project-detail-column">
              <OverviewRightColumn project={project} refreshProjects={refreshProjects} />
            </div>
          </>
        )}

        {activeTab === 'library' && (
          <div className="nexus-project-detail-column">
            <LibraryPanel
              key={id}
              projectId={id!}
              initialItemId={searchParams.get('item')}
              initialNewKind={libraryNewKind(searchParams.get('new'))}
            />
          </div>
        )}

        {activeTab === 'code' && (
          <div className="nexus-project-detail-column">
            <CodePanel
              projectId={id!}
              roots={codeWorkspaceRoots}
              selectedRoot={codeWorkspaceRoot}
              onSelectRoot={setCodeWorkspaceRoot}
              onExitReconciliation={exitReconciliationWorkspace}
            />
          </div>
        )}
      </div>
    </div>
  )
}

/** `?new=` on the Library tab: which written kind to start, if any. */
function libraryNewKind(value: string | null): 'brief' | 'guide' | 'note' | null {
  return value === 'brief' || value === 'guide' || value === 'note' ? value : null
}
