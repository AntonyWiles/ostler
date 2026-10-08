import { useEffect, useRef, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import {
  HarnessControlExport,
  HarnessControlExportMerge,
  HarnessProjectState,
  HumanControlReconciliation,
  NexusWorkspaceComparison
} from '@shared/nexus-api'
import { CodeWorkspaceRoot } from '../project-detail/types'
import { Badge, Button, useConfirm } from '../../ui'
import {
  Bot,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  HardDrive,
  Icon,
  Play,
  RefreshCw
} from '../../ui/icons'
import './AgentsView.css'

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
      title: `Add the agent work to ${controlExport.humanBranch} in your folder?`,
      body: `This adds ${plural(controlExport.ahead, 'commit')} of agent work to the branch you have checked out in your folder. Nothing is pushed.`,
      confirmLabel: 'Add to your folder'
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
          label: `Resolve your folder and the ${BRAND.name} copy`,
          path: result.value.worktreePath
        })
      }
    } finally {
      setReconciliationBusy(false)
    }
  }
  const discardReconciliation = async () => {
    const ok = await confirm({
      title: 'Discard this resolution?',
      body: `The changes you made while resolving are lost. Your folder and the ${BRAND.name} copy of your project stay as they are.`,
      confirmLabel: 'Discard resolution',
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
      title: `Apply this resolution to the ${BRAND.name} copy of your project?`,
      body: 'Your folder stays as it is.',
      confirmLabel: 'Apply resolution'
    })
    if (!ok) return
    setReconciliationBusy(true)
    const result = await window.nexusAPI.applyHumanControlReconciliation(harnessState.projectId)
    setReconciliationBusy(false)
    if (!result.ok) return setHarnessError(result.error)
    await refreshWorkspaceComparison()
    await refreshReconciliation()
  }

  const relationshipTone =
    workspaceComparison?.relationship === 'equal'
      ? 'success'
      : workspaceComparison?.relationship === 'diverged'
        ? 'danger'
        : 'neutral'

  return (
    <>
      <details
        className="agents-section agents-boundary"
        aria-label={`${BRAND.name} copy of your project`}
        open={
          workspaceComparison !== null &&
          (!workspaceComparison.agentStartAllowed || waitingCommits > 0)
            ? true
            : undefined
        }
      >
        <summary className="agents-boundary__summary">
          <span className="agents-boundary__heading">
            <span className="agents-boundary__eyebrow">Where agent work goes</span>
            <h3>Agents work in the {BRAND.name} copy of your project</h3>
            {waitingCommits > 0 && (
              <Badge tone="warning">
                {plural(waitingCommits, 'commit')} of agent work not in your folder yet
              </Badge>
            )}
          </span>
          <span className="agents-section__meta">
            {workspaceComparison?.available
              ? `${workspaceComparison.relationship} · ${workspaceComparison.ahead} ahead · ${workspaceComparison.behind} behind`
              : workspaceComparison
                ? "Couldn't compare with origin"
                : 'Not checked yet'}
          </span>
        </summary>

        <div className="agents-boundary__body">
          <ol className="agents-boundary__flow" aria-label="Where agent work goes">
            <li>
              <Icon icon={Folder} />
              <strong>Your folder</strong>
              <span>{BRAND.name} only reads it</span>
            </li>
            <li aria-hidden="true" className="agents-boundary__arrow">
              <Icon icon={ChevronRight} />
            </li>
            <li>
              <Icon icon={HardDrive} />
              <strong>{BRAND.name} copy</strong>
              <span>
                {workspaceComparison?.controlBranch ? (
                  <details>
                    <summary>Details</summary>
                    {workspaceComparison.controlBranch}
                  </details>
                ) : (
                  'Created on first use'
                )}
              </span>
            </li>
            <li aria-hidden="true" className="agents-boundary__arrow">
              <Icon icon={ChevronRight} />
            </li>
            <li>
              <Icon icon={Bot} />
              <strong>Agent workspaces</strong>
              <span>One per agent run · never pushed</span>
            </li>
          </ol>

          <div className="agents-boundary__status">
            {workspaceComparison?.available ? (
              <>
                <Badge tone={relationshipTone}>{workspaceComparison.relationship}</Badge>
                <span>origin/{workspaceComparison.originBranch}</span>
                <span>{workspaceComparison.ahead} ahead</span>
                <span>{workspaceComparison.behind} behind</span>
                <span>{plural(workspaceComparison.changedFiles, 'changed file')}</span>
                <span>
                  Last matched{' '}
                  {workspaceComparison.lastEqualAt
                    ? formatDistanceToNow(new Date(workspaceComparison.lastEqualAt), {
                        addSuffix: true
                      })
                    : 'not yet observed'}
                </span>
              </>
            ) : (
              <span>
                Couldn't compare with origin: {workspaceComparison?.message ?? 'not checked yet'}
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              className="agents-boundary__refresh"
              onClick={() => void refreshWorkspaceComparison()}
              disabled={workspaceComparisonBusy}
            >
              {workspaceComparisonBusy ? 'Checking origin…' : 'Refresh origin'}
            </Button>
          </div>

          {workspaceComparison && !workspaceComparison.agentStartAllowed && (
            <div className="agents-callout" data-tone="warning">
              <div className="agents-callout__text">
                <strong>Agents paused: the {BRAND.name} copy is out of date</strong>
                <span>{workspaceComparison.agentStartMessage}</span>
              </div>
              <div className="agents-callout__actions">
                {!workspaceComparison.humanWorkingTreeDirty &&
                  workspaceComparison.humanRelationship === 'human-ahead' && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={workspaceComparisonBusy}
                      onClick={() => void importHumanCheckoutIntoControl()}
                    >
                      Bring in your committed work
                    </Button>
                  )}
                {workspaceComparison.humanRelationship === 'diverged' && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={reconciliationBusy}
                    onClick={() => void prepareReconciliation()}
                  >
                    {reconciliationBusy ? 'Preparing…' : 'Resolve in Nexus'}
                  </Button>
                )}
              </div>
            </div>
          )}

          {reconciliation?.active && (
            <div className="agents-callout" data-tone="warning">
              <div className="agents-callout__text">
                <strong>
                  {reconciliation.stale
                    ? 'This resolution is out of date'
                    : `Resolving your folder and the ${BRAND.name} copy`}
                </strong>
                <span>
                  {plural(
                    reconciliation.conflictFiles.filter((file) => file.state === 'unresolved')
                      .length,
                    'conflict'
                  )}{' '}
                  left.
                  {reconciliation.message ? ` ${reconciliation.message}` : ''}
                </span>
                <details>
                  <summary>Details</summary>
                  Your folder {reconciliation.humanCommit?.slice(0, 8)} · {BRAND.name} copy{' '}
                  {reconciliation.originalControlCommit?.slice(0, 8)}
                </details>
              </div>
              <div className="agents-callout__actions">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={reconciliationBusy || reconciliation.stale}
                  onClick={() =>
                    reconciliation.worktreePath &&
                    openCodeWorkspace({
                      label: `Resolve your folder and the ${BRAND.name} copy`,
                      path: reconciliation.worktreePath
                    })
                  }
                >
                  Continue resolution
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={
                    reconciliationBusy ||
                    reconciliation.stale ||
                    reconciliation.conflictFiles.some((file) => file.state === 'unresolved')
                  }
                  onClick={() => void applyReconciliation()}
                >
                  Apply resolution
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="agents-danger-text"
                  disabled={reconciliationBusy}
                  onClick={() => void discardReconciliation()}
                >
                  Discard resolution
                </Button>
              </div>
            </div>
          )}

          {workspaceComparison?.relationship === 'ahead' &&
            workspaceComparison.ahead === 1 &&
            workspaceComparison.behind === 0 &&
            workspaceComparison.changedFiles === 0 &&
            workspaceComparison.humanRelationship === 'control-ahead' && (
              <div className="agents-callout" data-tone="info">
                <div className="agents-callout__text">
                  <strong>The {BRAND.name} copy has an extra, empty import commit</strong>
                  <span>
                    Its files already match your folder. Lining it up makes the {BRAND.name} copy
                    point at your latest commit exactly.
                  </span>
                </div>
                <div className="agents-callout__actions">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={workspaceComparisonBusy}
                    onClick={() => void importHumanCheckoutIntoControl()}
                  >
                    Line up the {BRAND.name} copy
                  </Button>
                </div>
              </div>
            )}

          {workspaceComparison?.controlPath && (
            <div className="agents-export">
              <div className="agents-callout__text">
                <strong>Bring agent work into your folder</strong>
                <p>
                  Accepted agent work lives in the {BRAND.name} copy of your project, not in your
                  folder. This copies it into your folder as a new branch. Your files, your current
                  branch and your uncommitted changes are untouched, and nothing is pushed. Then
                  merge it yourself, or let {BRAND.name} merge it for you.
                </p>
                <p>
                  {waitingCommits > 0
                    ? `${plural(waitingCommits, 'commit')} of agent work ${waitingCommits === 1 ? 'is' : 'are'} not in your folder yet.`
                    : `Your folder already has all the agent work ${BRAND.name} holds.`}
                </p>
              </div>
              <div className="agents-callout__actions">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={exportBusy || workspaceComparisonBusy}
                  onClick={() => void exportToCheckout()}
                >
                  {exportBusy ? 'Copying…' : 'Bring agent work into your folder'}
                </Button>
              </div>
              {controlExport && (
                <div className="agents-export__result">
                  <p>
                    Created <code>{controlExport.branchName}</code> in your folder,{' '}
                    {plural(controlExport.ahead, 'commit')} ahead of{' '}
                    <code>{controlExport.humanBranch}</code>. Review it, then merge:
                  </p>
                  <code className="agents-command">{controlExport.diffCommand}</code>
                  <code className="agents-command">{controlExport.mergeCommand}</code>
                  <div className="agents-callout__actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Copy}
                      onClick={() =>
                        void window.nexusAPI.copyText(
                          `${controlExport.diffCommand}
${controlExport.mergeCommand}`
                        )
                      }
                    >
                      Copy commands
                    </Button>
                    {!exportMerge && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={exportBusy}
                        onClick={() => void mergeExport()}
                      >
                        Add to {controlExport.humanBranch}…
                      </Button>
                    )}
                  </div>
                  {exportMerge && (
                    <div>
                      <p>
                        Added to <code>{exportMerge.humanBranch}</code> in your folder.
                      </p>
                      <details>
                        <summary>Details</summary>
                        Merge commit <code>{exportMerge.commit.slice(0, 8)}</code>. To undo it:{' '}
                        <code>git reset --hard {exportMerge.previousCommit.slice(0, 8)}</code>
                      </details>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {workspaceComparison?.controlPath && (
            <footer className="agents-boundary__footer">
              <details>
                <summary>Details</summary>
                <code title={workspaceComparison.controlPath}>
                  {workspaceComparison.controlPath}
                </code>
              </details>
              <Button
                variant="secondary"
                size="sm"
                icon={FolderOpen}
                onClick={() =>
                  openCodeWorkspace({
                    label: `${BRAND.name} copy of your project`,
                    path: workspaceComparison.controlPath!
                  })
                }
              >
                Open the {BRAND.name} copy
              </Button>
            </footer>
          )}
        </div>
      </details>

      <details
        className="agents-section agents-disclosure"
        open={startedSessionPrompt ? true : undefined}
      >
        <summary>Start a connected agent</summary>
        <p>
          Starts only the next queued task; {BRAND.name} won't launch an idle agent. One click
          starts the agent run, switches to the Code tab already pointed at a fresh agent workspace
          (labelled Low integrity on Windows), and prepares a prompt with a token that belongs to
          this run alone. Paste it into a new conversation with your agent; there's nothing to name
          or describe first.
        </p>
        <div>
          <Button
            variant="primary"
            icon={Play}
            disabled={
              harnessBusy ||
              workspaceSlotsFull ||
              !harnessState.taskQueue.some((task) => task.status === 'pending' && !task.reservedBy)
            }
            onClick={() => void startSandboxedSession()}
          >
            Start next queued task
          </Button>
        </div>
        {workspaceSlotsFull && (
          <p>
            {workspaceCapacity.used}/{workspaceCapacity.maximum} agent workspaces are waiting for
            review. Accept or discard the changes in one below before you start another task.
          </p>
        )}
        {startedSessionPrompt && (
          <div>
            <pre className="agents-pre">{startedSessionPrompt}</pre>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={async () => {
                if (!(await copyStartedSessionPrompt())) return
                setStartedSessionPromptCopied(true)
                setTimeout(() => setStartedSessionPromptCopied(false), 2000)
              }}
            >
              {startedSessionPromptCopied ? 'Copied' : 'Copy prompt'}
            </Button>
          </div>
        )}
      </details>
    </>
  )
}
