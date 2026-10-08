import React, { useEffect, useRef, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import {
  HarnessControlExport,
  HarnessControlExportMerge,
  HarnessProjectState,
  HumanControlReconciliation,
  NexusWorkspaceComparison
} from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../project-detail/types'
import { useConfirm } from '../../ui'

interface WorkspaceBoundarySectionProps {
  harnessState: HarnessProjectState
  workspaceComparison: NexusWorkspaceComparison | null
  workspaceComparisonBusy: boolean
  refreshWorkspaceComparison: () => Promise<void>
  importHumanCheckoutIntoControl: () => Promise<void>
  openCodeWorkspace: (root: CodeWorkspaceRoot) => void
  harnessBusy: boolean
  workspaceSlotsFull: boolean
  workspaceCapacity: { used: number; maximum: number }
  /** The started session's prompt with its token masked; main holds the real one. */
  startedSessionPrompt: string | null
  /** Builds and copies the real prompt in main; false when that failed (the error is shown). */
  copyStartedSessionPrompt: () => Promise<boolean>
  startSandboxedSession: () => Promise<void>
  setHarnessError: (err: string | null) => void
}

export function WorkspaceBoundarySection({
  harnessState,
  workspaceComparison,
  workspaceComparisonBusy,
  refreshWorkspaceComparison,
  importHumanCheckoutIntoControl,
  openCodeWorkspace,
  harnessBusy,
  workspaceSlotsFull,
  workspaceCapacity,
  startedSessionPrompt,
  copyStartedSessionPrompt,
  startSandboxedSession,
  setHarnessError
}: WorkspaceBoundarySectionProps) {
  const confirm = useConfirm()
  const [startedSessionPromptCopied, setStartedSessionPromptCopied] = useState(false)
  const [controlExport, setControlExport] = useState<HarnessControlExport | null>(null)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportMerge, setExportMerge] = useState<HarnessControlExportMerge | null>(null)
  const waitingCommits = workspaceComparison?.humanControlAhead ?? 0

  /**
   * The other half of export, for people who would rather not type Git: merges
   * the exported branch into the branch it was measured against. It writes to
   * their checked-out branch, so it asks first, and the main process refuses a
   * dirty checkout and aborts a conflicting merge instead of leaving markers.
   */
  const mergeExport = async () => {
    if (!controlExport) return
    const ok = await confirm({
      title: `Merge ${controlExport.branchName} into ${controlExport.humanBranch}?`,
      body: `This adds ${controlExport.ahead} commit${controlExport.ahead === 1 ? '' : 's'} of agent work to your checked-out branch. Nothing is pushed.`,
      confirmLabel: 'Merge into checkout'
    })
    if (!ok) return
    setHarnessError(null)
    setExportBusy(true)
    try {
      const result = await window.nexusAPI.mergeHarnessExportIntoCheckout(
        harnessState.projectId,
        controlExport.branchName,
        controlExport.humanBranch
      )
      if (!result.ok) return setHarnessError(result.error)
      setExportMerge(result.value)
      await refreshWorkspaceComparison()
    } finally {
      setExportBusy(false)
    }
  }

  /**
   * Copies the agent work into the human's checkout as a branch. Nexus never
   * merges it for them, so this is safe to press with a dirty working tree:
   * nothing they have open is touched.
   */
  const exportToCheckout = async () => {
    setHarnessError(null)
    setExportBusy(true)
    try {
      const result = await window.nexusAPI.exportHarnessControlToCheckout(harnessState.projectId)
      if (!result.ok) return setHarnessError(result.error)
      setControlExport(result.value)
      setExportMerge(null)
      await refreshWorkspaceComparison()
    } finally {
      setExportBusy(false)
    }
  }
  const [reconciliation, setReconciliation] = useState<HumanControlReconciliation | null>(null)
  const [reconciliationBusy, setReconciliationBusy] = useState(false)

  // An active reconciliation makes this call run Git in the main process. At a
  // two-second tick, a call slower than the interval used to have the next one
  // stacked on top of it, and the results could land out of order.
  const reconciliationInFlight = useRef(false)
  const refreshReconciliation = async () => {
    if (!harnessState.projectId || reconciliationInFlight.current) return
    reconciliationInFlight.current = true
    try {
      const result = await window.nexusAPI.getHumanControlReconciliation(harnessState.projectId)
      if (result.ok) setReconciliation(result.value)
    } finally {
      reconciliationInFlight.current = false
    }
  }
  useEffect(() => {
    void refreshReconciliation()
    const interval = window.setInterval(() => void refreshReconciliation(), 2_000)
    return () => window.clearInterval(interval)
  }, [harnessState.projectId])
  const prepareReconciliation = async () => {
    setHarnessError(null)
    setReconciliationBusy(true)
    try {
      const result = await window.nexusAPI.prepareHumanControlReconciliation(harnessState.projectId)
      if (!result.ok) return setHarnessError(result.error)
      setReconciliation(result.value)
      await refreshWorkspaceComparison()
      if (result.value.worktreePath) {
        openCodeWorkspace({
          label: 'Human/control reconciliation',
          path: result.value.worktreePath
        })
      }
    } finally {
      setReconciliationBusy(false)
    }
  }
  const discardReconciliation = async () => {
    const ok = await confirm({
      title: 'Discard this isolated reconciliation workspace?',
      body: 'Your checkout and Nexus control will remain unchanged.',
      confirmLabel: 'Discard reconciliation',
      tone: 'danger'
    })
    if (!ok) return
    setReconciliationBusy(true)
    const result = await window.nexusAPI.discardHumanControlReconciliation(harnessState.projectId)
    setReconciliationBusy(false)
    if (!result.ok) return setHarnessError(result.error)
    await refreshReconciliation()
  }
  const applyReconciliation = async () => {
    const ok = await confirm({
      title: 'Apply this validated reconciliation to Nexus private control?',
      body: 'Your checkout will remain unchanged.',
      confirmLabel: 'Apply reconciliation'
    })
    if (!ok) return
    setReconciliationBusy(true)
    const result = await window.nexusAPI.applyHumanControlReconciliation(harnessState.projectId)
    setReconciliationBusy(false)
    if (!result.ok) return setHarnessError(result.error)
    await refreshWorkspaceComparison()
    await refreshReconciliation()
  }

  return (
    <>
      <details
        className="nexus-private-workspace"
        aria-label="Private Nexus workspace"
        open={
          workspaceComparison !== null &&
          (!workspaceComparison.agentStartAllowed || waitingCommits > 0)
            ? true
            : undefined
        }
      >
        <summary style={{ cursor: 'pointer' }}>
          <header>
            <div>
              <span className="nexus-private-workspace-eyebrow">Workspace boundary</span>
              <h3>Nexus owns agent Git work</h3>
              {waitingCommits > 0 && (
                <span className="nexus-private-workspace-waiting">
                  {waitingCommits} commit{waitingCommits === 1 ? '' : 's'} of agent work not in your
                  checkout yet
                </span>
              )}
            </div>
            <span>
              {workspaceComparison?.available
                ? `${workspaceComparison.relationship} · ${workspaceComparison.ahead} ahead · ${workspaceComparison.behind} behind`
                : workspaceComparison
                  ? 'origin comparison unavailable'
                  : 'not checked yet'}
            </span>
          </header>
        </summary>
        <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '12px 0 0' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void refreshWorkspaceComparison()}
            disabled={workspaceComparisonBusy}
          >
            {workspaceComparisonBusy ? 'Checking origin…' : 'Refresh origin'}
          </button>
        </div>
        <div className="nexus-private-workspace-flow">
          <div>
            <strong>Your checkout</strong>
            <span>Read-only to Nexus</span>
          </div>
          <i aria-hidden="true">→</i>
          <div>
            <strong>Private Nexus control</strong>
            <span>{workspaceComparison?.controlBranch ?? 'Created on first use'}</span>
          </div>
          <i aria-hidden="true">→</i>
          <div>
            <strong>Agent sessions</strong>
            <span>Own branches · no origin remote</span>
          </div>
        </div>
        <div className="nexus-private-workspace-summary">
          {workspaceComparison?.available ? (
            <>
              <strong className={`is-${workspaceComparison.relationship}`}>
                {workspaceComparison.relationship}
              </strong>
              <span>origin/{workspaceComparison.originBranch}</span>
              <span>{workspaceComparison.ahead} ahead</span>
              <span>{workspaceComparison.behind} behind</span>
              <span>{workspaceComparison.changedFiles} changed files</span>
              <span>
                Equal{' '}
                {workspaceComparison.lastEqualAt
                  ? formatDistanceToNow(new Date(workspaceComparison.lastEqualAt), {
                      addSuffix: true
                    })
                  : 'not yet observed'}
              </span>
            </>
          ) : (
            <span>
              Origin comparison unavailable: {workspaceComparison?.message ?? 'not checked yet'}
            </span>
          )}
        </div>
        {workspaceComparison && !workspaceComparison.agentStartAllowed && (
          <div className="nexus-private-workspace-warning">
            <div className="nexus-private-workspace-warning-copy">
              <strong>Agents paused: workspace is not fresh</strong>
              <span>{workspaceComparison.agentStartMessage}</span>
            </div>
            <div className="nexus-private-workspace-actions">
              {!workspaceComparison.humanWorkingTreeDirty &&
                workspaceComparison.humanRelationship === 'human-ahead' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={workspaceComparisonBusy}
                    onClick={() => void importHumanCheckoutIntoControl()}
                  >
                    Import committed human work
                  </button>
                )}
              {workspaceComparison.humanRelationship === 'diverged' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={reconciliationBusy}
                  onClick={() => void prepareReconciliation()}
                >
                  {reconciliationBusy ? 'Preparing…' : 'Resolve in Nexus'}
                </button>
              )}
            </div>
          </div>
        )}
        {reconciliation?.active && (
          <div className="nexus-private-workspace-warning">
            <strong>
              {reconciliation.stale
                ? 'Reconciliation is stale'
                : 'Human/control reconciliation in progress'}
            </strong>
            <span>
              {reconciliation.conflictFiles.filter((file) => file.state === 'unresolved').length}{' '}
              {reconciliation.conflictFiles.filter((file) => file.state === 'unresolved').length ===
              1
                ? 'conflict'
                : 'conflicts'}{' '}
              remaining. Human {reconciliation.humanCommit?.slice(0, 8)} · Nexus{' '}
              {reconciliation.originalControlCommit?.slice(0, 8)}
              {reconciliation.message ? ` ${reconciliation.message}` : ''}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={reconciliationBusy || reconciliation.stale}
              onClick={() =>
                reconciliation.worktreePath &&
                openCodeWorkspace({
                  label: 'Human/control reconciliation',
                  path: reconciliation.worktreePath
                })
              }
            >
              Continue resolution
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={
                reconciliationBusy ||
                reconciliation.stale ||
                reconciliation.conflictFiles.some((file) => file.state === 'unresolved')
              }
              onClick={() => void applyReconciliation()}
            >
              Apply resolution
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={reconciliationBusy}
              onClick={() => void discardReconciliation()}
            >
              Discard resolution
            </button>
          </div>
        )}
        {workspaceComparison?.relationship === 'ahead' &&
          workspaceComparison.ahead === 1 &&
          workspaceComparison.behind === 0 &&
          workspaceComparison.changedFiles === 0 &&
          workspaceComparison.humanRelationship === 'control-ahead' && (
            <div className="nexus-private-workspace-warning">
              <strong>Private control has a redundant import commit</strong>
              <span>
                Its files already match your checkout. Aligning it makes the control branch point at
                the latest commit exactly.
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={workspaceComparisonBusy}
                onClick={() => void importHumanCheckoutIntoControl()}
              >
                Align private control
              </button>
            </div>
          )}
        {workspaceComparison?.controlPath && (
          <div className="nexus-control-export">
            <div>
              <strong>Get the agent work into your checkout</strong>
              <p>
                Merged agent work lives in Nexus's private repository, not in your project folder.
                This copies it there as a new branch — your files, your current branch, and your
                uncommitted changes are untouched, and nothing is pushed. Then merge it yourself, or
                let Nexus merge it for you.
              </p>
              <p>
                {waitingCommits > 0
                  ? `${waitingCommits} commit${waitingCommits === 1 ? '' : 's'} of agent work ${waitingCommits === 1 ? 'is' : 'are'} not in your checkout yet.`
                  : 'Your checkout already has all the agent work Nexus holds.'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={exportBusy || workspaceComparisonBusy}
              onClick={() => void exportToCheckout()}
            >
              {exportBusy ? 'Copying…' : 'Copy into my checkout…'}
            </button>
            {controlExport && (
              <div className="nexus-control-export-result">
                <p>
                  Created <code>{controlExport.branchName}</code> in your checkout,{' '}
                  {controlExport.ahead} commit{controlExport.ahead === 1 ? '' : 's'} ahead of{' '}
                  <code>{controlExport.humanBranch}</code>. Review it, then merge:
                </p>
                <code className="nexus-control-export-command">{controlExport.diffCommand}</code>
                <code className="nexus-control-export-command">{controlExport.mergeCommand}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    void window.nexusAPI.copyText(
                      `${controlExport.diffCommand}
${controlExport.mergeCommand}`
                    )
                  }
                >
                  Copy commands
                </button>
                {exportMerge ? (
                  <p>
                    Merged into <code>{exportMerge.humanBranch}</code> as{' '}
                    <code>{exportMerge.commit.slice(0, 8)}</code>. To undo it:{' '}
                    <code>git reset --hard {exportMerge.previousCommit.slice(0, 8)}</code>
                  </p>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={exportBusy}
                    onClick={() => void mergeExport()}
                  >
                    Merge into {controlExport.humanBranch}…
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {workspaceComparison?.controlPath && (
          <footer>
            <code title={workspaceComparison.controlPath}>{workspaceComparison.controlPath}</code>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                openCodeWorkspace({
                  label: 'Nexus private control',
                  path: workspaceComparison.controlPath!
                })
              }
            >
              Open private control
            </button>
          </footer>
        )}
      </details>

      <details
        className="nexus-project-detail-agent-section nexus-agent-launch-disclosure"
        open={startedSessionPrompt ? true : undefined}
      >
        <summary>Start an isolated agent workspace</summary>
        <p className="nexus-project-detail-harness-help" style={{ margin: '-4px 0 10px' }}>
          Starts only the next pending task; Nexus will not launch an idle agent. One click:
          registers the session, switches to the Code tab already pointed at a fresh, isolated
          worktree/branch labeled Low integrity (Windows only), and prepares a ready-to-paste prompt
          with a token that belongs to this session alone. Paste it into a brand-new agent session —
          nothing to name or describe first.
        </p>
        <div className="nexus-harness-form">
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              harnessBusy ||
              workspaceSlotsFull ||
              !harnessState.taskQueue.some((task) => task.status === 'pending' && !task.reservedBy)
            }
            onClick={startSandboxedSession}
          >
            Start next queued task
          </button>
        </div>
        {workspaceSlotsFull && (
          <p className="nexus-project-detail-harness-help">
            {workspaceCapacity.used}/{workspaceCapacity.maximum} workspaces are awaiting review.
            Merge or discard a completed workspace below before starting another task.
          </p>
        )}
        {startedSessionPrompt && (
          <div className="nexus-harness-connect">
            <pre className="nexus-project-detail-session-prompt">{startedSessionPrompt}</pre>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                if (!(await copyStartedSessionPrompt())) return
                setStartedSessionPromptCopied(true)
                setTimeout(() => setStartedSessionPromptCopied(false), 2000)
              }}
            >
              {startedSessionPromptCopied ? 'Copied' : 'Copy prompt'}
            </button>
          </div>
        )}
      </details>
    </>
  )
}
