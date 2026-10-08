import { useEffect, useState } from 'react'
import type {
  ProjectDriftNode,
  ProjectDriftOverview as ProjectDriftOverviewState
} from '@shared/nexus-api'
import { Badge, Button, Card, EmptyState, InlineAlert, Section, type BadgeTone } from '../../ui'
import { GitBranch, RefreshCw } from '../../ui/icons'
import './DriftOverview.css'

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

const SEVERITY_TONE: Record<string, BadgeTone> = {
  ok: 'success',
  warning: 'warning',
  critical: 'danger',
  unavailable: 'neutral'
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
    <Card as="section" className="drift">
      <Section
        title="Code drift overview"
        headingLevel={2}
        description={`Distance from ${drift?.defaultBranch ?? 'the default branch'} across your folder, the Nexus copy and every agent workspace for this project.`}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            loading={loading}
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {!error && !loading && !nodes.length && (
          <EmptyState
            icon={GitBranch}
            headingLevel={3}
            title="Nothing to compare yet"
            description="Once the folder has commits, this shows how its branches differ, so you can see what isn't merged yet."
          />
        )}

        {nodes.length > 0 && (
          <>
            <div className="drift__legend" aria-hidden="true">
              <span>
                <span className="drift__dot" data-tone="success" /> ok
              </span>
              <span>
                <span className="drift__dot" data-tone="warning" /> warning
              </span>
              <span>
                <span className="drift__dot" data-tone="danger" /> critical
              </span>
              <span className="drift__axis">behind ← trunk → ahead</span>
            </div>

            <ul className="drift__rows">
              {nodes.map((node) => {
                const check = conflictChecks[node.id]
                const showConflictAction = node.kind === 'session' || node.kind === 'review'
                const isUnavailable = node.relationship === 'unavailable'
                const severity = isUnavailable ? 'unavailable' : node.severity
                const tree = node.workingTree
                const clean =
                  tree &&
                  tree.modified === 0 &&
                  tree.untracked === 0 &&
                  tree.staged === 0 &&
                  tree.conflicted === 0
                return (
                  <li key={node.id} className="drift__item">
                    <div className="drift__row">
                      <div className="drift__label">
                        <div className="drift__title">
                          {node.label}
                          {KIND_SUFFIX[node.kind] && (
                            <span className="drift__kind">{KIND_SUFFIX[node.kind]}</span>
                          )}
                        </div>
                        <div className="drift__branch">{node.branch ?? '—'}</div>
                      </div>
                      <div
                        className="drift__bar"
                        role="img"
                        aria-label={`${node.behind} behind, ${node.ahead} ahead`}
                      >
                        <div className="drift__trunk" />
                        {node.behind > 0 && (
                          <div
                            className="drift__behind"
                            style={{ width: `${scaleWidth(node.behind, maxLog)}%` }}
                          >
                            <span>-{node.behind}</span>
                          </div>
                        )}
                        {node.ahead > 0 && (
                          <div
                            className="drift__ahead"
                            style={{ width: `${scaleWidth(node.ahead, maxLog)}%` }}
                          >
                            <span>+{node.ahead}</span>
                          </div>
                        )}
                      </div>
                      <div className="drift__chips">
                        {tree ? (
                          <>
                            {tree.conflicted > 0 && (
                              <Badge tone="danger">C {tree.conflicted}</Badge>
                            )}
                            {tree.modified > 0 && <Badge>M {tree.modified}</Badge>}
                            {tree.untracked > 0 && <Badge>U {tree.untracked}</Badge>}
                            {tree.staged > 0 && <Badge>S {tree.staged}</Badge>}
                            {clean && <Badge>clean</Badge>}
                          </>
                        ) : (
                          <Badge>—</Badge>
                        )}
                      </div>
                      <Badge
                        tone={SEVERITY_TONE[severity] ?? 'neutral'}
                        className="drift__severity"
                      >
                        {severity}
                      </Badge>
                    </div>

                    {node.severity === 'critical' && !isUnavailable && (
                      <div className="drift__alert">
                        <span>
                          {node.relationship === 'diverged'
                            ? 'Diverged from the default branch — history has split both ways, reconciling will take real work.'
                            : 'Far behind the default branch — reconciling will take real work.'}
                        </span>
                        {showConflictAction && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={check?.loading}
                            disabled={check?.loading}
                            onClick={() => void checkConflicts(node.id)}
                          >
                            {check?.loading ? 'Checking…' : 'Check conflicts'}
                          </Button>
                        )}
                      </div>
                    )}

                    {check && !check.loading && (
                      <div className="drift__result">
                        {check.error && <InlineAlert tone="danger">{check.error}</InlineAlert>}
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
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </Section>
    </Card>
  )
}
