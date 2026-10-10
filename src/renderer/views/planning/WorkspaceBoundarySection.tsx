import { useEffect, useRef, useState } from 'react'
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
import { t } from '@shared/i18n'
import { formatRelativeTime } from '@shared/format'
import { Trans } from '../../i18n/Trans'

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
  /** A one-click start is waiting for its workspace to be prepared. */
  startingSession?: boolean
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
  startingSession = false,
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
      title: t('agents:workspaceBoundarySection.addAgentWorkFolder', {
        humanBranch: controlExport.humanBranch
      }),
      body: t('agents:workspaceBoundarySection.addsCommitsAgentWork', {
        count: controlExport.ahead
      }),
      confirmLabel: t('agents:workspaceBoundarySection.addFolder')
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
          label: t('agents:workspaceBoundarySection.resolveFolderCopy'),
          path: result.value.worktreePath
        })
      }
    } finally {
      setReconciliationBusy(false)
    }
  }
  const discardReconciliation = async () => {
    const ok = await confirm({
      title: t('agents:workspaceBoundarySection.discardResolution2'),
      body: t('agents:workspaceBoundarySection.changesMadeWhileResolving'),
      confirmLabel: t('agents:workspaceBoundarySection.discardResolution'),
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
      title: t('agents:workspaceBoundarySection.applyResolutionCopyProject'),
      body: t('agents:workspaceBoundarySection.folderStays'),
      confirmLabel: t('agents:workspaceBoundarySection.applyResolution')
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
        aria-label={t('agents:workspaceBoundarySection.copyProject')}
        open={
          workspaceComparison !== null &&
          (!workspaceComparison.agentStartAllowed || waitingCommits > 0)
            ? true
            : undefined
        }
      >
        <summary className="agents-boundary__summary">
          <span className="agents-boundary__heading">
            <span className="agents-boundary__eyebrow">
              {t('agents:workspaceBoundarySection.whereAgentWorkGoes')}
            </span>
            <h3>{t('agents:workspaceBoundarySection.agentsWorkCopyProject')}</h3>
            {waitingCommits > 0 && (
              <Badge tone="warning">
                {t('agents:workspaceBoundarySection.commitsAgentWorkNot', {
                  count: waitingCommits
                })}
              </Badge>
            )}
          </span>
          <span className="agents-section__meta">
            {workspaceComparison?.available
              ? t('agents:workspaceBoundarySection.aheadBehind', {
                  relationship: workspaceComparison.relationship,
                  ahead: workspaceComparison.ahead,
                  behind: workspaceComparison.behind
                })
              : workspaceComparison
                ? t('agents:workspaceBoundarySection.couldntCompareOrigin2')
                : t('agents:workspaceBoundarySection.notCheckedYet')}
          </span>
        </summary>

        <div className="agents-boundary__body">
          <ol
            className="agents-boundary__flow"
            aria-label={t('agents:workspaceBoundarySection.whereAgentWorkGoes')}
          >
            <li>
              <Icon icon={Folder} />
              <strong>{t('agents:workspaceBoundarySection.folder')}</strong>
              <span>{t('agents:workspaceBoundarySection.onlyReads')}</span>
            </li>
            <li aria-hidden="true" className="agents-boundary__arrow">
              <Icon icon={ChevronRight} />
            </li>
            <li>
              <Icon icon={HardDrive} />
              <strong>{t('agents:workspaceBoundarySection.copy')}</strong>
              <span>
                {workspaceComparison?.controlBranch ? (
                  <details>
                    <summary>{t('agents:workspaceBoundarySection.details')}</summary>
                    {workspaceComparison.controlBranch}
                  </details>
                ) : (
                  t('agents:workspaceBoundarySection.createdFirstUse')
                )}
              </span>
            </li>
            <li aria-hidden="true" className="agents-boundary__arrow">
              <Icon icon={ChevronRight} />
            </li>
            <li>
              <Icon icon={Bot} />
              <strong>{t('agents:workspaceBoundarySection.agentWorkspaces')}</strong>
              <span>{t('agents:workspaceBoundarySection.onePerAgentRun')}</span>
            </li>
          </ol>

          <div className="agents-boundary__status">
            {workspaceComparison?.available ? (
              <>
                <Badge tone={relationshipTone}>
                  {t(
                    `agents:workspaceBoundarySection.relationship.${workspaceComparison.relationship}`
                  )}
                </Badge>
                <span>origin/{workspaceComparison.originBranch}</span>
                <span>
                  {t('agents:workspaceBoundarySection.ahead', { ahead: workspaceComparison.ahead })}
                </span>
                <span>
                  {t('agents:workspaceBoundarySection.behind', {
                    behind: workspaceComparison.behind
                  })}
                </span>
                <span>
                  {t('agents:workspaceBoundarySection.changedFiles', {
                    count: workspaceComparison.changedFiles
                  })}
                </span>
                <span>
                  {workspaceComparison.lastEqualAt
                    ? t('agents:workspaceBoundarySection.lastMatchedWhen', {
                        when: formatRelativeTime(
                          new Date(workspaceComparison.lastEqualAt).getTime()
                        )
                      })
                    : t('agents:workspaceBoundarySection.lastMatchedNever')}
                </span>
              </>
            ) : (
              <span>
                {workspaceComparison?.message
                  ? t('agents:workspaceBoundarySection.couldntCompareWith', {
                      reason: workspaceComparison.message
                    })
                  : t('agents:workspaceBoundarySection.couldntCompareNotChecked')}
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
              {workspaceComparisonBusy
                ? t('agents:workspaceBoundarySection.checkingOrigin')
                : t('agents:workspaceBoundarySection.refreshOrigin')}
            </Button>
          </div>

          {workspaceComparison && !workspaceComparison.agentStartAllowed && (
            <div className="agents-callout" data-tone="warning">
              <div className="agents-callout__text">
                <strong>{t('agents:workspaceBoundarySection.agentsPausedCopyOut')}</strong>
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
                      {t('agents:workspaceBoundarySection.bringCommittedWork')}
                    </Button>
                  )}
                {workspaceComparison.humanRelationship === 'diverged' && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={reconciliationBusy}
                    onClick={() => void prepareReconciliation()}
                  >
                    {reconciliationBusy
                      ? t('agents:workspaceBoundarySection.preparing')
                      : t('agents:workspaceBoundarySection.resolveNexus')}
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
                    ? t('agents:workspaceBoundarySection.resolutionOutDate')
                    : t('agents:workspaceBoundarySection.resolvingFolderCopy')}
                </strong>
                <span>
                  {t('agents:workspaceBoundarySection.conflictsLeft', {
                    count: reconciliation.conflictFiles.filter(
                      (file) => file.state === 'unresolved'
                    ).length
                  })}
                  {reconciliation.message ? ` ${reconciliation.message}` : null}
                </span>
                <details>
                  <summary>{t('agents:workspaceBoundarySection.details')}</summary>
                  {t('agents:workspaceBoundarySection.commits', {
                    folder: reconciliation.humanCommit?.slice(0, 8) ?? '',
                    copy: reconciliation.originalControlCommit?.slice(0, 8) ?? ''
                  })}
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
                      label: t('agents:workspaceBoundarySection.resolveFolderCopy'),
                      path: reconciliation.worktreePath
                    })
                  }
                >
                  {t('agents:workspaceBoundarySection.continueResolution')}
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
                  {t('agents:workspaceBoundarySection.applyResolution')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="agents-danger-text"
                  disabled={reconciliationBusy}
                  onClick={() => void discardReconciliation()}
                >
                  {t('agents:workspaceBoundarySection.discardResolution')}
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
                  <strong>{t('agents:workspaceBoundarySection.copyHasExtraEmpty')}</strong>
                  <span>{t('agents:workspaceBoundarySection.filesAlreadyMatchFolder')}</span>
                </div>
                <div className="agents-callout__actions">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={workspaceComparisonBusy}
                    onClick={() => void importHumanCheckoutIntoControl()}
                  >
                    {t('agents:workspaceBoundarySection.lineUpCopy')}
                  </Button>
                </div>
              </div>
            )}

          {workspaceComparison?.controlPath && (
            <div className="agents-export">
              <div className="agents-callout__text">
                <strong>{t('agents:workspaceBoundarySection.bringAgentWorkInto')}</strong>
                <p>{t('agents:workspaceBoundarySection.acceptedAgentWorkLives')}</p>
                <p>
                  {waitingCommits > 0
                    ? t('agents:workspaceBoundarySection.commitsAgentWorkNot2', {
                        count: waitingCommits
                      })
                    : t('agents:workspaceBoundarySection.folderAlreadyHasAll')}
                </p>
              </div>
              <div className="agents-callout__actions">
                <Button
                  variant="primary"
                  size="sm"
                  // With nothing waiting, the copy can only fail; the line
                  // above already says the folder has everything.
                  disabled={exportBusy || workspaceComparisonBusy || waitingCommits === 0}
                  onClick={() => void exportToCheckout()}
                >
                  {exportBusy
                    ? t('agents:workspaceBoundarySection.copying')
                    : t('agents:workspaceBoundarySection.bringAgentWorkInto')}
                </Button>
              </div>
              {controlExport && (
                <div className="agents-export__result">
                  <p>
                    <Trans
                      i18nKey="agents:workspaceBoundarySection.exportCreated"
                      count={controlExport.ahead}
                      values={{
                        count: controlExport.ahead,
                        branch: controlExport.branchName,
                        target: controlExport.humanBranch
                      }}
                      components={{ code: <code /> }}
                    />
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
                      {t('agents:workspaceBoundarySection.copyCommands')}
                    </Button>
                    {!exportMerge && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={exportBusy}
                        onClick={() => void mergeExport()}
                      >
                        {t('agents:workspaceBoundarySection.add', {
                          humanBranch: controlExport.humanBranch
                        })}
                      </Button>
                    )}
                  </div>
                  {exportMerge && (
                    <div>
                      <p>
                        <Trans
                          i18nKey="agents:workspaceBoundarySection.addedToBranch"
                          values={{ branch: exportMerge.humanBranch }}
                          components={{ code: <code /> }}
                        />
                      </p>
                      <details>
                        <summary>{t('agents:workspaceBoundarySection.details')}</summary>
                        <Trans
                          i18nKey="agents:workspaceBoundarySection.mergeCommitUndo"
                          values={{
                            commit: exportMerge.commit.slice(0, 8),
                            command: `git reset --hard ${exportMerge.previousCommit.slice(0, 8)}`
                          }}
                          components={{ code: <code /> }}
                        />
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
                <summary>{t('agents:workspaceBoundarySection.details')}</summary>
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
                    label: t('agents:workspaceBoundarySection.copyProject'),
                    path: workspaceComparison.controlPath!
                  })
                }
              >
                {t('agents:workspaceBoundarySection.openCopy')}
              </Button>
            </footer>
          )}
        </div>
      </details>

      <details
        className="agents-section agents-disclosure"
        open={startedSessionPrompt ? true : undefined}
      >
        <summary>{t('agents:workspaceBoundarySection.startConnectedAgent')}</summary>
        <p>{t('agents:workspaceBoundarySection.startsOnlyNextQueued')}</p>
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
            {startingSession
              ? t('agents:workspaceBoundarySection.preparingWorkspace')
              : t('agents:workspaceBoundarySection.startNextQueuedTask')}
          </Button>
        </div>
        {workspaceSlotsFull && (
          <p>
            {t('agents:workspaceBoundarySection.agentWorkspacesWaitingReview', {
              used: workspaceCapacity.used,
              maximum: workspaceCapacity.maximum
            })}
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
              {startedSessionPromptCopied
                ? t('agents:workspaceBoundarySection.copied')
                : t('agents:workspaceBoundarySection.copyPrompt')}
            </Button>
          </div>
        )}
      </details>
    </>
  )
}
