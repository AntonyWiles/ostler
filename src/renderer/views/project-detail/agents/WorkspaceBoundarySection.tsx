import React, { useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { HarnessProjectState, NexusWorkspaceComparison } from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../types'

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
  startedSessionPrompt: string | null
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
  startSandboxedSession,
  setHarnessError
}: WorkspaceBoundarySectionProps) {
  const [startedSessionPromptCopied, setStartedSessionPromptCopied] = useState(false)

  return (
    <>
      <details
        className="nexus-private-workspace"
        aria-label="Private Nexus workspace"
        open={
          workspaceComparison !== null && !workspaceComparison.agentStartAllowed ? true : undefined
        }
      >
        <summary style={{ cursor: 'pointer' }}>
          <header>
            <div>
              <span className="nexus-private-workspace-eyebrow">Workspace boundary</span>
              <h3>Nexus owns agent Git work</h3>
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
            <strong>Agents paused: workspace is not fresh</strong>
            <span>{workspaceComparison.agentStartMessage}</span>
            {!workspaceComparison.humanWorkingTreeDirty &&
              ['human-ahead', 'diverged'].includes(workspaceComparison.humanRelationship) && (
                <button
                  type="button"
                  disabled={workspaceComparisonBusy}
                  onClick={() => void importHumanCheckoutIntoControl()}
                >
                  Import committed human work
                </button>
              )}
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
                disabled={workspaceComparisonBusy}
                onClick={() => void importHumanCheckoutIntoControl()}
              >
                Align private control
              </button>
            </div>
          )}
        {workspaceComparison?.controlPath && (
          <footer>
            <code title={workspaceComparison.controlPath}>{workspaceComparison.controlPath}</code>
            <button
              type="button"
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
              onClick={async () => {
                const copied = await window.nexusAPI.copyText(startedSessionPrompt)
                if (!copied.ok) {
                  setHarnessError(copied.error)
                  return
                }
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
