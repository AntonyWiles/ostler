import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { projectFolder } from '@shared/project-folder'
import { BRAND } from '@shared/brand'
import type { ProjectViewProps } from '../../navigation/view-props'
import { useWorkspaceComparison } from '../../hooks/useWorkspaceComparison'
import { CodePanel } from '../project-detail/CodePanel'
import type { CodeWorkspaceRoot } from '../project-detail/types'
import '../ProjectDetailView.css'
import { t } from '@shared/i18n'

/** The reconciliation copy's name in the folder list (P11.1: read when shown). */
const reconciliationLabel = () => t('projects:filesTab.reconciliation')

/**
 * Files: the file browser, editor and command runner across the project's
 * checkout, Nexus's private control copy and every agent workspace (the old
 * Code tab). The registry loads it lazily, so Monaco loads only here.
 * `?rootLabel=&rootPath=` opens a specific workspace (from Agents or a
 * session review).
 */
export function FilesTab({ project, ws }: ProjectViewProps) {
  const projectId = project.id
  const [searchParams] = useSearchParams()
  const { workspaceComparison, refreshWorkspaceComparison } = useWorkspaceComparison(projectId)
  const harnessState = ws.harnessState

  const requestedLabel = searchParams.get('rootLabel')
  const requestedPath = searchParams.get('rootPath')
  const [selectedRoot, setSelectedRoot] = useState<CodeWorkspaceRoot | null>(() =>
    requestedLabel && requestedPath ? { label: requestedLabel, path: requestedPath } : null
  )
  // A link arriving while Files is already open selects its workspace too.
  useEffect(() => {
    if (requestedLabel && requestedPath)
      setSelectedRoot({ label: requestedLabel, path: requestedPath })
  }, [requestedLabel, requestedPath])

  const [reconciliationRoot, setReconciliationRoot] = useState<CodeWorkspaceRoot | null>(null)

  // The roots include private control and every agent worktree, so this
  // needs the workspace comparison that the Agents view also reads.
  useEffect(() => {
    void refreshWorkspaceComparison()
  }, [projectId])

  useEffect(() => {
    let active = true
    void window.nexusAPI.getHumanControlReconciliation(projectId).then((result) => {
      if (!active || !result.ok) return
      setReconciliationRoot(
        result.value.active && result.value.worktreePath
          ? { label: reconciliationLabel(), path: result.value.worktreePath }
          : null
      )
    })
    return () => {
      active = false
    }
  }, [projectId])

  const roots = useMemo<CodeWorkspaceRoot[]>(() => {
    const list: CodeWorkspaceRoot[] = []
    // A human/control reconciliation is an explicit, Nexus-owned scratch
    // workspace selected from Workspace Boundary. Keep it in the root list
    // while it is selected so Files does not silently fall back to private
    // control before the user has finished resolving it.
    if (reconciliationRoot) {
      list.push(reconciliationRoot)
    } else if (selectedRoot?.label === reconciliationLabel()) {
      list.push(selectedRoot)
    }
    if (workspaceComparison?.controlPath) {
      list.push({
        label: t('projects:filesTab.copyProjectDefault'),
        path: workspaceComparison.controlPath
      })
    }
    for (const session of harnessState?.activeSessions ?? []) {
      if (session.workspace?.worktreePath) {
        list.push({
          label: t('projects:filesTab.agent', {
            sessionTitle: session.title,
            slotId: session.workspace.slotId
          }),
          path: session.workspace.worktreePath
        })
      }
    }
    for (const session of harnessState?.reviewSessions ?? []) {
      if (session.workspace?.worktreePath) {
        list.push({
          label: t('projects:filesTab.agentReview', {
            sessionTitle: session.title,
            slotId: session.workspace.slotId
          }),
          path: session.workspace.worktreePath
        })
      }
    }
    const folder = projectFolder(project)
    if (folder)
      list.push({
        label: t('projects:filesTab.folder', { projectName: project.name }),
        path: folder
      })
    return list
  }, [
    selectedRoot,
    reconciliationRoot,
    harnessState?.activeSessions,
    harnessState?.reviewSessions,
    project,
    workspaceComparison?.controlPath
  ])

  const exitReconciliation = useCallback(() => {
    setReconciliationRoot(null)
    setSelectedRoot((root) => (root?.label === reconciliationLabel() ? null : root))
  }, [])

  return (
    <div className="nexus-project-detail-grid nexus-project-detail-grid--code">
      <div className="nexus-project-detail-column">
        <CodePanel
          projectId={projectId}
          roots={roots}
          selectedRoot={selectedRoot}
          onSelectRoot={setSelectedRoot}
          onExitReconciliation={exitReconciliation}
        />
      </div>
    </div>
  )
}
