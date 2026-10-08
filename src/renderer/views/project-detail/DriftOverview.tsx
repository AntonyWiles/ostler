import { useEffect, useState } from 'react'
import type {
  ProjectDriftNode,
  ProjectDriftOverview as ProjectDriftOverviewState
} from '@shared/nexus-api'
import { Badge, Button, Card, EmptyState, InlineAlert, Section, type BadgeTone } from '../../ui'
import { GitBranch, RefreshCw } from '../../ui/icons'
import './DriftOverview.css'
import { t } from '@shared/i18n'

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
  get review() {
    return t('projects:driftOverview.review')
  }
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
        title={t('projects:driftOverview.codeDriftOverview')}
        headingLevel={2}
        description={
          drift?.defaultBranch
            ? t('projects:driftOverview.distanceFromBranch', { branch: drift.defaultBranch })
            : t('projects:driftOverview.distanceFromDefault')
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            loading={loading}
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? t('projects:driftOverview.refreshing') : t('projects:driftOverview.refresh')}
          </Button>
        }
      >
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {!error && !loading && !nodes.length && (
          <EmptyState
            icon={GitBranch}
            headingLevel={3}
            title={t('projects:driftOverview.nothingCompareYet')}
            description={t('projects:driftOverview.onceFolderHasCommits')}
          />
        )}

        {nodes.length > 0 && (
          <>
            <div className="drift__legend" aria-hidden="true">
              <span>
                <span className="drift__dot" data-tone="success" /> {t('projects:driftOverview.ok')}
              </span>
              <span>
                <span className="drift__dot" data-tone="warning" />{' '}
                {t('projects:driftOverview.warning')}
              </span>
              <span>
                <span className="drift__dot" data-tone="danger" />{' '}
                {t('projects:driftOverview.critical')}
              </span>
              <span className="drift__axis">{t('projects:driftOverview.behindTrunkAhead')}</span>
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
                        aria-label={t('projects:driftOverview.behindAhead', {
                          behind: node.behind,
                          ahead: node.ahead
                        })}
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
                              <Badge tone="danger">
                                {t('projects:driftOverview.c', { conflicted: tree.conflicted })}
                              </Badge>
                            )}
                            {tree.modified > 0 && (
                              <Badge>
                                {t('projects:driftOverview.m', { modified: tree.modified })}
                              </Badge>
                            )}
                            {tree.untracked > 0 && (
                              <Badge>
                                {t('projects:driftOverview.u', { untracked: tree.untracked })}
                              </Badge>
                            )}
                            {tree.staged > 0 && (
                              <Badge>
                                {t('projects:driftOverview.s', { staged: tree.staged })}
                              </Badge>
                            )}
                            {clean && <Badge>{t('projects:driftOverview.clean')}</Badge>}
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
                            ? t('projects:driftOverview.divergedDefaultBranchHistory')
                            : t('projects:driftOverview.farBehindDefaultBranch')}
                        </span>
                        {showConflictAction && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={check?.loading}
                            disabled={check?.loading}
                            onClick={() => void checkConflicts(node.id)}
                          >
                            {check?.loading
                              ? t('projects:driftOverview.checking')
                              : t('projects:driftOverview.checkConflicts')}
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
                              {t('projects:driftOverview.filesWouldConflict', {
                                count: check.files.length,
                                join: check.files.join(', ')
                              })}
                            </span>
                          ) : (
                            <span>{t('projects:driftOverview.noConflictsBranchMerges')}</span>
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
