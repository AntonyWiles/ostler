import { useEffect, useState } from 'react'
import type {
  ProjectDriftNode,
  ProjectDriftOverview as ProjectDriftOverviewState
} from '@shared/nexus-api'

interface DriftOverviewProps {
  projectId: string
}

interface ConflictCheckState {
  loading: boolean
  files?: string[]
  error?: string
}

const KIND_SUFFIX: Record<ProjectDriftNode['kind'], string> = {
  control: '',
  human: '',
  session: '',
  review: ' · review'
}

function scaleWidth(count: number, maxLog: number): number {
  if (count <= 0 || maxLog <= 0) return 0
  return Math.max(4, Math.round((Math.log2(count + 1) / maxLog) * 45))
}

export function DriftOverview({ projectId }: DriftOverviewProps) {
  const [drift, setDrift] = useState<ProjectDriftOverviewState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflictChecks, setConflictChecks] = useState<Record<string, ConflictCheckState>>({})

  const load = async () => {
    setLoading(true)
    setError(null)
    const result = await window.nexusAPI.getProjectDriftOverview(projectId)
    if (result.ok) setDrift(result.value)
    else setError(result.error)
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [projectId])

  const checkConflicts = async (sessionId: string) => {
    setConflictChecks((prev) => ({ ...prev, [sessionId]: { loading: true } }))
    const result = await window.nexusAPI.checkSessionDriftConflicts(projectId, sessionId)
    setConflictChecks((prev) => ({
      ...prev,
      [sessionId]: result.ok
        ? { loading: false, files: result.value.conflictFiles }
        : { loading: false, error: result.error }
    }))
  }

  const nodes = drift?.nodes ?? []
  const maxLog = Math.max(1, ...nodes.map((n) => Math.log2(Math.max(n.ahead, n.behind) + 1)))

  return (
    <div className="nexus-project-detail-card nexus-drift-overview">
      <div className="nexus-knowledge-toolbar">
        <div>
          <h2>Code drift overview</h2>
          <p className="nexus-drift-subtitle">
            Distance from {drift?.defaultBranch ?? 'the default branch'} across every worktree Nexus
            manages for this project.
          </p>
        </div>
        <button
          className={`nexus-project-detail-btn-secondary${loading ? ' busy' : ''}`}
          disabled={loading}
          onClick={() => void load()}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <p className="nexus-project-tasks-error">{error}</p>}

      {!error && !loading && !nodes.length && (
        <p className="nexus-project-detail-empty">No worktrees to compare yet.</p>
      )}

      {nodes.length > 0 && (
        <>
          <div className="nexus-drift-legend">
            <span>
              <span className="nexus-drift-dot ok" /> ok
            </span>
            <span>
              <span className="nexus-drift-dot warning" /> warning
            </span>
            <span>
              <span className="nexus-drift-dot critical" /> critical
            </span>
            <span className="nexus-drift-legend-axis">behind ← trunk → ahead</span>
          </div>

          <div className="nexus-drift-rows">
            {nodes.map((node) => {
              const check = conflictChecks[node.id]
              const showConflictAction = node.kind === 'session' || node.kind === 'review'
              const isUnavailable = node.relationship === 'unavailable'
              return (
                <div key={node.id}>
                  <div className="nexus-drift-row">
                    <div className="nexus-drift-row-label">
                      <div className="nexus-drift-row-title">
                        {node.label}
                        {KIND_SUFFIX[node.kind] && (
                          <span className="nexus-drift-row-kind">{KIND_SUFFIX[node.kind]}</span>
                        )}
                      </div>
                      <div className="nexus-drift-row-branch">{node.branch ?? '—'}</div>
                    </div>
                    <div className="nexus-drift-bar">
                      <div className="nexus-drift-bar-trunk" />
                      {node.behind > 0 && (
                        <div
                          className="nexus-drift-bar-behind"
                          style={{ width: `${scaleWidth(node.behind, maxLog)}%` }}
                        >
                          <span>-{node.behind}</span>
                        </div>
                      )}
                      {node.ahead > 0 && (
                        <div
                          className="nexus-drift-bar-ahead"
                          style={{ width: `${scaleWidth(node.ahead, maxLog)}%` }}
                        >
                          <span>+{node.ahead}</span>
                        </div>
                      )}
                    </div>
                    <div className="nexus-drift-chips">
                      {node.workingTree ? (
                        <>
                          {node.workingTree.conflicted > 0 && (
                            <span className="nexus-drift-chip danger">
                              C {node.workingTree.conflicted}
                            </span>
                          )}
                          {node.workingTree.modified > 0 && (
                            <span className="nexus-drift-chip">M {node.workingTree.modified}</span>
                          )}
                          {node.workingTree.untracked > 0 && (
                            <span className="nexus-drift-chip">U {node.workingTree.untracked}</span>
                          )}
                          {node.workingTree.staged > 0 && (
                            <span className="nexus-drift-chip">S {node.workingTree.staged}</span>
                          )}
                          {node.workingTree.modified === 0 &&
                            node.workingTree.untracked === 0 &&
                            node.workingTree.staged === 0 &&
                            node.workingTree.conflicted === 0 && (
                              <span className="nexus-drift-chip">clean</span>
                            )}
                        </>
                      ) : (
                        <span className="nexus-drift-chip">—</span>
                      )}
                    </div>
                    <div
                      className={`nexus-drift-severity ${isUnavailable ? 'unavailable' : node.severity}`}
                    >
                      {isUnavailable ? 'unavailable' : node.severity}
                    </div>
                  </div>

                  {node.severity === 'critical' && !isUnavailable && (
                    <div className="nexus-drift-alert">
                      <span>
                        {node.relationship === 'diverged'
                          ? 'Diverged from the default branch — history has split both ways, reconciling will take real work.'
                          : 'Far behind the default branch — reconciling will take real work.'}
                      </span>
                      {showConflictAction && (
                        <button
                          className={`nexus-project-detail-btn-secondary${check?.loading ? ' busy' : ''}`}
                          disabled={check?.loading}
                          onClick={() => void checkConflicts(node.id)}
                        >
                          {check?.loading ? 'Checking…' : 'Check conflicts'}
                        </button>
                      )}
                    </div>
                  )}

                  {check && !check.loading && (
                    <div className="nexus-drift-conflict-result">
                      {check.error && (
                        <span className="nexus-project-tasks-error">{check.error}</span>
                      )}
                      {check.files &&
                        (check.files.length ? (
                          <span>
                            {check.files.length} file{check.files.length === 1 ? '' : 's'} would
                            conflict: {check.files.join(', ')}
                          </span>
                        ) : (
                          <span>No conflicts — this branch merges cleanly right now.</span>
                        ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
