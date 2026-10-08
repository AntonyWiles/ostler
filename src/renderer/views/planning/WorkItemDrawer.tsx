import { useState } from 'react'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type {
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  TaskStatusReviewItem
} from '@shared/nexus-api'
import { COLUMNS, diffLineClass, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { assertResult } from '../../utils/unwrap-result'
import { TaskReviewPanel } from './TaskReviewPanel'
import { AgentReportModal } from './AgentReportModal'
import { RejectWorkForm } from './RejectWorkForm'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useConfirm } from '../../ui'
import { WorkItemSourcesSection } from './WorkItemSourcesSection'
import { WorkItemAttachmentsSection } from './WorkItemAttachmentsSection'
import { ProposedAttachments } from '../../components/ProposedAttachments'
import { useFeatures } from '../../navigation/features'

/** 1 for a top-level item, 2 for its child, 3 for its grandchild. */
function depthOf(item: PlanningWorkItem, byId: Map<string, PlanningWorkItem>): number {
  let depth = 1
  let current: PlanningWorkItem = item
  const seen = new Set<string>([item.id])
  while (current.parentWorkItemId) {
    const parent = byId.get(current.parentWorkItemId)
    if (!parent || seen.has(parent.id)) break
    seen.add(parent.id)
    depth++
    current = parent
  }
  return depth
}

/** Distinct (phaseNumber, phaseName) pairs already used by children of `parentId`, sorted by phase number. */
function subtaskPhasesOf(
  workItems: PlanningWorkItem[],
  parentId: string
): { number: number; name: string }[] {
  const byNumber = new Map<number, string>()
  for (const child of workItems) {
    if (child.parentWorkItemId === parentId && child.subtaskPhaseNumber != null) {
      byNumber.set(child.subtaskPhaseNumber, child.subtaskPhaseName)
    }
  }
  return Array.from(byNumber.entries())
    .map(([number, name]) => ({ number, name }))
    .sort((a, b) => a.number - b.number)
}

function SubtasksSection({ ws }: { ws: PlanningWorkspace }) {
  const item = ws.selectedWorkItem
  // Collapsed unless there is something to see -- an empty add-subtask form
  // was costing ~120px on every item that has no subtasks.
  const [expanded, setExpanded] = useState(
    () => !!item && ws.workItems.some((child) => child.parentWorkItemId === item.id)
  )
  const [newTitle, setNewTitle] = useState('')
  const [phaseChoice, setPhaseChoice] = useState('')
  const [newPhaseName, setNewPhaseName] = useState('')
  if (!item) return null

  const depth = depthOf(item, ws.workItemsById)
  const children = ws.workItems.filter((candidate) => candidate.parentWorkItemId === item.id)
  const phases = subtaskPhasesOf(ws.workItems, item.id)
  const nextPhaseNumber =
    phases.length > 0 ? Math.max(...phases.map((phase) => phase.number)) + 1 : 1
  const canAddSubtask = depth < 3

  if (children.length === 0 && !canAddSubtask) return null

  const addSubtask = async () => {
    if (!newTitle.trim() || !phaseChoice) return
    const phaseNumber = phaseChoice === 'new' ? nextPhaseNumber : Number(phaseChoice)
    const phaseName =
      phaseChoice === 'new'
        ? newPhaseName.trim()
        : (phases.find((phase) => phase.number === phaseNumber)?.name ?? '')
    const created = await ws.createSubtask(item, newTitle.trim(), phaseNumber, phaseName)
    if (created) {
      setNewTitle('')
      setNewPhaseName('')
      setPhaseChoice('')
    }
  }

  return (
    <section className="nexus-planning-subtasks" aria-label="Subtasks">
      <header className="nexus-planning-subtasks-header">
        <button
          type="button"
          className="nexus-plan-task-tree-toggle"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse subtasks' : 'Expand subtasks'}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? '▾' : '▸'}
        </button>
        <strong>Subtasks{children.length > 0 ? ` (${children.length})` : ''}</strong>
      </header>
      {expanded && (
        <div className="nexus-planning-subtasks-body">
          {phases.map((phase) => (
            <div key={phase.number} className="nexus-planning-subtask-phase">
              <div className="nexus-planning-subtask-phase-label">
                Phase {phase.number}
                {phase.name ? ` — ${phase.name}` : ''}
              </div>
              <ul>
                {children
                  .filter((child) => (child.subtaskPhaseNumber ?? 1) === phase.number)
                  .map((child) => (
                    <li key={child.id}>
                      <button
                        type="button"
                        className="nexus-planning-subtask-link"
                        onClick={() => ws.openWorkItem(child)}
                      >
                        {child.title}
                      </button>
                      <span
                        className={`nexus-project-task-status nexus-project-task-status--${child.status}`}
                      >
                        {COLUMNS.find((column) => column.status === child.status)?.label}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          {canAddSubtask ? (
            <div className="nexus-planning-add-subtask">
              <input
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                placeholder="New subtask title"
                aria-label="New subtask title"
              />
              <select
                aria-label="New subtask phase"
                value={phaseChoice}
                onChange={(event) => setPhaseChoice(event.target.value)}
              >
                <option value="" disabled>
                  Choose a phase…
                </option>
                {phases.map((phase) => (
                  <option key={phase.number} value={String(phase.number)}>
                    Phase {phase.number}
                    {phase.name ? ` — ${phase.name}` : ''}
                  </option>
                ))}
                <option value="new">+ New phase (Phase {nextPhaseNumber})</option>
              </select>
              {phaseChoice === 'new' && (
                <input
                  value={newPhaseName}
                  onChange={(event) => setNewPhaseName(event.target.value)}
                  placeholder="Phase name (optional)"
                  aria-label="New phase name"
                />
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={ws.busy || !newTitle.trim() || !phaseChoice}
                onClick={() => void addSubtask()}
              >
                Add subtask
              </button>
            </div>
          ) : (
            <p className="nexus-planning-subtask-depth-limit">
              Subtasks nest up to three levels deep — this item is already at the limit.
            </p>
          )}
        </div>
      )}
    </section>
  )
}

const VERIFICATION_LABELS: Record<string, string> = {
  unverified: 'Unverified',
  pending: 'Pending review',
  passed: 'Passed',
  failed: 'Failed',
  'needs-rework': 'Needs rework'
}

function VerificationSection({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  const item = ws.selectedWorkItem
  const [busy, setBusy] = useState(false)
  const [finding, setFinding] = useState<TaskStatusReviewItem | null>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [taskReviewOpen, setTaskReviewOpen] = useState(false)
  if (!item) return null

  const runReview = async () => {
    setBusy(true)
    setReviewError(null)
    try {
      const result = await window.nexusAPI.reviewTaskStatus(item.projectId, [item.id])
      assertResult(result)
      setFinding(result.value.items[0] ?? null)
    } catch (error) {
      setReviewError(
        error instanceof Error ? error.message : "Couldn't review this task. Try again."
      )
    } finally {
      setBusy(false)
    }
  }

  const accept = async () => {
    if (!finding) return
    setBusy(true)
    setReviewError(null)
    try {
      const result = await window.nexusAPI.acceptTaskStatusReview(
        item.id,
        finding.recommendedVerification,
        finding.evidenceAssessment
      )
      assertResult(result)
      setFinding(null)
      await ws.loadPlanning()
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Couldn't accept finding. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="nexus-planning-verification" aria-label="Verification">
      <header>
        <div>
          <strong>Verification</strong>
          <span className={`nexus-planning-verification-badge status-${item.verificationStatus}`}>
            {VERIFICATION_LABELS[item.verificationStatus] ?? item.verificationStatus}
          </span>
        </div>
        <div className="nexus-planning-verification-actions">
          {features.ai && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-ai"
              title="Draft a clearer scope and a checklist you can check off"
              disabled={ws.aiImproveBusy}
              onClick={() => void ws.improveWorkItem()}
            >
              {ws.aiImproveBusy ? 'Improving…' : 'Improve scope'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTaskReviewOpen(true)}
          >
            Review history…
          </button>
          {features.ai && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-ai"
              disabled={busy}
              onClick={() => void runReview()}
            >
              {busy ? 'Reviewing…' : 'Review with AI'}
            </button>
          )}
        </div>
      </header>

      {taskReviewOpen && (
        <TaskReviewPanel
          task={item}
          planningWorkItems={ws.workItems}
          onClose={() => setTaskReviewOpen(false)}
          onWorkItemCreated={() => void ws.loadPlanning()}
          onOpenWorkItem={(workItemId) => {
            const target = ws.workItems.find((candidate) => candidate.id === workItemId)
            if (target) {
              setTaskReviewOpen(false)
              ws.openWorkItem(target)
            }
          }}
        />
      )}
      {item.verificationNotes && <p>{item.verificationNotes}</p>}
      {reviewError && (
        <div className="nexus-planning-error" role="alert">
          {reviewError}
        </div>
      )}
      {finding && (
        <div className="nexus-planning-verification-finding">
          <p>{finding.evidenceAssessment}</p>
          {finding.concerns.length > 0 && (
            <ul>
              {finding.concerns.map((concern) => (
                <li key={concern}>{concern}</li>
              ))}
            </ul>
          )}
          <footer>
            <span>
              Recommends <strong>{VERIFICATION_LABELS[finding.recommendedVerification]}</strong> ·{' '}
              {finding.confidence} confidence
            </span>
            <div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFinding(null)}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => void accept()}
              >
                Accept this finding
              </button>
            </div>
          </footer>
        </div>
      )}
    </section>
  )
}

export function WorkItemDrawer({ ws }: { ws: PlanningWorkspace }) {
  // Agent and AI controls appear only while their feature is on (D10, D11).
  const features = useFeatures()
  const [reportOpen, setReportOpen] = useState(false)
  const [commitMessage, setCommitMessage] = useState<string | null>(null)
  // Discard is destructive and irreversible, so it asks first.
  const confirm = useConfirm()
  const [rejectOpen, setRejectOpen] = useState(false)
  // The improvement draft's proposed attachments the human left ticked, per draft.
  const [draftAttachments, setDraftAttachments] = useState<{ key: string; ids: string[] } | null>(
    null
  )
  if (!ws.selectedWorkItem) return null
  const selectedWorkItem = ws.selectedWorkItem
  const selectedHarnessSession = ws.selectedHarnessSession
  const improvement = ws.aiWorkItemDraft
  const improvementAttachments =
    improvement && draftAttachments?.key === improvement.generatedAt
      ? draftAttachments.ids
      : (improvement?.attachments ?? [])

  /**
   * Applying the draft holds its ticked attachments (recorded as Nexus AI's)
   * and its re-linked sources as pending; saving the work item records them.
   */
  const applyImprovement = () => {
    if (!improvement) return
    ws.applyWorkItemImprovement(improvementAttachments)
  }
  return (
    <ModalBackdrop className="nexus-planning-drawer-backdrop" onClose={ws.closeWorkItem}>
      <aside
        className="nexus-planning-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-work-item-title"
      >
        <header>
          <div className="nexus-planning-drawer-heading">
            <span className="nexus-planning-eyebrow">
              {selectedWorkItem.taskCode ? selectedWorkItem.taskCode : 'TASK'}
            </span>
            <h2 id="planning-work-item-title" title={selectedWorkItem.title}>
              {selectedWorkItem.title}
            </h2>
          </div>
          <button aria-label="Close details" onClick={ws.closeWorkItem}>
            ×
          </button>
        </header>
        <form onSubmit={(event) => void ws.saveWorkItem(event)}>
          <div className="nexus-planning-drawer-body">
            {ws.error && (
              <div className="nexus-planning-error" role="alert">
                {ws.error}
              </div>
            )}
            {features.agents && ws.selectedHarnessTask?.report && (
              <div className="nexus-planning-agent-handoff">
                <div>
                  <strong>Agent report</strong>
                  <span>What the agent said it did for this task.</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setReportOpen(true)}
                >
                  View report…
                </button>
              </div>
            )}
            <VerificationSection ws={ws} />
            <SubtasksSection ws={ws} />
            {features.agents &&
              selectedWorkItem.linkedHarnessTaskId &&
              ws.harnessState?.taskQueue.some(
                (task) =>
                  task.id === selectedWorkItem.linkedHarnessTaskId &&
                  task.status === 'pending' &&
                  !task.reservedBy &&
                  !task.claimedBy
              ) && (
                <div className="nexus-planning-agent-handoff">
                  <div>
                    <strong>Hand to a connected agent</strong>
                    <span>
                      Copies the task and the connection details as one instruction to paste into
                      your agent.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void ws.copyAgentHandoff(selectedWorkItem)}
                  >
                    {ws.handoffCopiedId === selectedWorkItem.id ? 'Copied' : 'Copy prompt + token'}
                  </button>
                </div>
              )}
            {features.agents && selectedHarnessSession?.workspace && (
              <section
                className="nexus-planning-git-review"
                aria-label="Agent changes and review options"
              >
                <header>
                  <div>
                    <span className="nexus-planning-eyebrow">Review changes</span>
                    <h3>Agent workspace changes</h3>
                    <p>
                      {selectedHarnessSession.status === 'done'
                        ? 'Look over the changes, then accept or discard them.'
                        : 'Live preview refreshes while the agent works.'}
                    </p>
                  </div>
                  <span
                    className={`nexus-planning-session-status ${
                      selectedHarnessSession.status === 'done' &&
                      ws.sessionDiff?.mergeReadiness === 'ready'
                        ? 'done'
                        : ws.sessionDiff?.mergeReadiness === 'needs_commit'
                          ? 'needs-commit'
                          : selectedHarnessSession.status
                    }`}
                  >
                    <i />{' '}
                    {selectedHarnessSession.status !== 'done'
                      ? 'Live'
                      : ws.sessionDiff?.mergeReadiness === 'ready'
                        ? 'Ready to accept'
                        : ws.sessionDiff?.mergeReadiness === 'needs_commit'
                          ? 'Needs commit'
                          : ws.sessionDiff?.mergeReadiness === 'no_changes'
                            ? 'No code changes'
                            : 'Checking changes'}
                  </span>
                </header>
                {ws.sessionDiffLoading && !ws.sessionDiff ? (
                  <p className="nexus-planning-git-loading">Loading code changes…</p>
                ) : ws.sessionDiff ? (
                  <>
                    <div className="nexus-planning-diff-summary">
                      <span>
                        <strong>{plural(ws.sessionDiff.filesChanged, 'file')}</strong>
                      </span>
                      <span className="addition">+{ws.sessionDiff.insertions}</span>
                      <span className="deletion">-{ws.sessionDiff.deletions}</span>
                      <details>
                        <summary>Details</summary>
                        <code>
                          {ws.sessionDiff.branchName} → {ws.sessionDiff.baseBranch}
                        </code>
                      </details>
                    </div>
                    {ws.sessionDiff.patch ? (
                      <pre
                        className="nexus-planning-code-preview"
                        aria-label="Changed code preview"
                      >
                        <code>
                          {ws.sessionDiff.patch.split('\n').map((line, index) => (
                            <span className={diffLineClass(line)} key={`${index}-${line}`}>
                              {line || ' '}
                              {'\n'}
                            </span>
                          ))}
                        </code>
                      </pre>
                    ) : (
                      <p className="nexus-planning-git-loading">
                        The agent hasn't changed anything yet.
                      </p>
                    )}
                    {ws.sessionDiff.mergeReadiness !== 'ready' && (
                      <p className="nexus-planning-git-loading">
                        {ws.sessionDiff.mergeReadinessReason}
                      </p>
                    )}
                    {ws.sessionDiff.uncommittedFiles.length > 0 && (
                      <p className="nexus-planning-git-loading nexus-planning-uncommitted-files">
                        Uncommitted files: {ws.sessionDiff.uncommittedFiles.join(', ')}
                      </p>
                    )}
                    {ws.sessionDiff.patchTruncated && (
                      <p className="nexus-planning-diff-truncated">
                        Preview limited to the first 200 KB of the patch.
                      </p>
                    )}
                  </>
                ) : null}
                <div className="nexus-planning-merge-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    // "No changes to merge" used to be a disabled dead end:
                    // merge was impossible and discard releases the task back
                    // to pending, so anything depending on this item could
                    // never be approved. Accepting an empty workspace is the
                    // way out -- nothing is merged, the task stays complete.
                    disabled={ws.busy}
                    title={
                      ws.sessionDiff?.mergeReadiness === 'no_changes'
                        ? 'Close this agent run as finished with no code changes. Nothing is added; its task stays complete so tasks that depend on it can go ahead.'
                        : `Accept these changes into the ${BRAND.name} copy of your project.`
                    }
                    onClick={() => {
                      if (ws.sessionDiff?.mergeReadiness === 'needs_commit') {
                        setCommitMessage(`Complete agent session: ${selectedHarnessSession.title}`)
                      } else {
                        void ws.mergeSelectedSession()
                      }
                    }}
                  >
                    {ws.sessionDiff?.mergeReadiness === 'no_changes'
                      ? 'Accept with no changes'
                      : 'Accept changes'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary nexus-planning-discard-button"
                    disabled={ws.busy}
                    title={
                      ws.sessionDiff && ws.sessionDiff.filesChanged > 0
                        ? `${plural(ws.sessionDiff.filesChanged, 'changed file')} will be permanently discarded and the task goes back to the queue.`
                        : 'Throws these changes away and puts the task back in the queue.'
                    }
                    onClick={async () => {
                      const changed = ws.sessionDiff?.filesChanged ?? 0
                      const ok = await confirm({
                        title: `Discard the changes for "${selectedWorkItem.title}"?`,
                        body:
                          changed > 0
                            ? `${plural(changed, 'changed file')} will be permanently discarded and the task goes back to the queue.`
                            : 'Throws these changes away and puts the task back in the queue.',
                        confirmLabel: 'Discard changes',
                        tone: 'danger'
                      })
                      if (ok) void ws.discardSelectedSession()
                    }}
                  >
                    Discard changes
                  </button>
                  {selectedHarnessSession.status === 'done' && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={ws.busy}
                      title="Send this work back with a reason, and say what should happen to the task next."
                      onClick={() => setRejectOpen((open) => !open)}
                    >
                      {rejectOpen ? 'Cancel rejection' : 'Reject…'}
                    </button>
                  )}
                </div>
                {rejectOpen && (
                  <RejectWorkForm
                    busy={ws.busy}
                    onReject={(reason, disposition) => {
                      setRejectOpen(false)
                      void ws.rejectSelectedSession(reason, disposition)
                    }}
                  />
                )}
              </section>
            )}
            {ws.aiWorkItemDraft && (
              <section className="nexus-planning-ai-improvement" aria-label="AI improvement draft">
                <header>
                  <div>
                    <span className="nexus-planning-eyebrow">Review before applying</span>
                    <h3>{ws.aiWorkItemDraft.title}</h3>
                  </div>
                  <span
                    className={`nexus-planning-priority nexus-planning-priority--${ws.aiWorkItemDraft.priority}`}
                  >
                    {ws.aiWorkItemDraft.priority}
                  </span>
                </header>
                <p>{ws.aiWorkItemDraft.description}</p>
                {ws.aiWorkItemDraft.acceptanceCriteria.length > 0 && (
                  <ul>
                    {ws.aiWorkItemDraft.acceptanceCriteria.map((criterion) => (
                      <li key={criterion}>{criterion}</li>
                    ))}
                  </ul>
                )}
                <small>{ws.aiWorkItemDraft.rationale}</small>
                {[...ws.aiWorkItemDraft.assumptions, ...ws.aiWorkItemDraft.warnings].map(
                  (caveat) => (
                    <small key={caveat}>{caveat}</small>
                  )
                )}
                <ProposedAttachments
                  projectId={selectedWorkItem.projectId}
                  proposed={ws.aiWorkItemDraft.attachments}
                  selected={improvementAttachments}
                  onChange={(ids) =>
                    setDraftAttachments({ key: ws.aiWorkItemDraft!.generatedAt, ids })
                  }
                />
                <footer>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => ws.setAiWorkItemDraft(null)}
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={applyImprovement}
                  >
                    Apply to editor
                  </button>
                </footer>
              </section>
            )}
            <label>
              Title
              <input
                autoFocus
                value={ws.editTitle}
                onChange={(event) => ws.setEditTitle(event.target.value)}
                required
              />
            </label>
            <label>
              Description
              <textarea
                value={ws.editDescription}
                onChange={(event) => ws.setEditDescription(event.target.value)}
                rows={5}
              />
            </label>
            <div className="nexus-planning-form-row">
              <label>
                Status
                <select
                  value={ws.editStatus}
                  disabled={selectedWorkItem.linkedHarnessTaskId !== null}
                  onChange={(event) =>
                    ws.setEditStatus(event.target.value as PlanningWorkItemStatus)
                  }
                >
                  {COLUMNS.map((column) => (
                    <option key={column.status} value={column.status}>
                      {column.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select
                  value={ws.editPriority}
                  onChange={(event) => ws.setEditPriority(event.target.value as PlanningPriority)}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
            </div>
            <div className="nexus-planning-form-row">
              <label>
                Milestone
                <select
                  value={ws.editMilestoneId}
                  onChange={(event) => ws.setEditMilestoneId(event.target.value)}
                >
                  <option value="">No milestone</option>
                  {ws.milestones.map((milestone) => (
                    <option key={milestone.id} value={milestone.id}>
                      {milestone.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Due date
                <input
                  type="date"
                  value={ws.editTargetDate}
                  onChange={(event) => ws.setEditTargetDate(event.target.value)}
                />
              </label>
            </div>
            <label>
              Labels
              <input
                value={ws.editLabels}
                onChange={(event) => ws.setEditLabels(event.target.value)}
                placeholder="frontend, release, documentation"
              />
            </label>
            <label>
              Checklist
              <textarea
                value={ws.editCriteria}
                onChange={(event) => ws.setEditCriteria(event.target.value)}
                placeholder="One thing to check per line"
                rows={5}
              />
            </label>
            <label className="nexus-auto-queue-toggle">
              <input
                type="checkbox"
                checked={ws.editAutoQueue}
                disabled={selectedWorkItem.linkedHarnessTaskId !== null}
                onChange={(event) => ws.setEditAutoQueue(event.target.checked)}
              />
              <span>
                <strong>Auto-continue queue</strong>
                <small>Eligible for same-agent continuation after it is explicitly queued.</small>
              </span>
            </label>
            {selectedWorkItem.parentWorkItemId &&
              (() => {
                const parentId = selectedWorkItem.parentWorkItemId as string
                const phases = subtaskPhasesOf(ws.workItems, parentId)
                const nextPhaseNumber =
                  phases.length > 0 ? Math.max(...phases.map((phase) => phase.number)) + 1 : 1
                const siblingCount = ws.workItems.filter(
                  (candidate) =>
                    candidate.parentWorkItemId === parentId &&
                    candidate.subtaskPhaseNumber === ws.editSubtaskPhaseNumber &&
                    candidate.id !== selectedWorkItem.id
                ).length
                return (
                  <div className="nexus-planning-form-row">
                    <label>
                      Phase
                      <select
                        value={ws.editSubtaskPhaseNumber ?? ''}
                        onChange={(event) => {
                          const number = Number(event.target.value)
                          ws.setEditSubtaskPhaseNumber(number)
                          const phase = phases.find((candidate) => candidate.number === number)
                          ws.setEditSubtaskPhaseName(phase?.name ?? '')
                        }}
                      >
                        {phases.map((phase) => (
                          <option key={phase.number} value={phase.number}>
                            Phase {phase.number}
                            {phase.name ? ` — ${phase.name}` : ''}
                          </option>
                        ))}
                        {!phases.some((phase) => phase.number === ws.editSubtaskPhaseNumber) && (
                          <option value={nextPhaseNumber}>Phase {nextPhaseNumber} (new)</option>
                        )}
                      </select>
                    </label>
                    <label>
                      Phase name
                      <input
                        value={ws.editSubtaskPhaseName}
                        disabled={siblingCount > 0}
                        title={
                          siblingCount > 0
                            ? 'Other tasks already share this phase name; rename them there instead'
                            : undefined
                        }
                        onChange={(event) => ws.setEditSubtaskPhaseName(event.target.value)}
                        placeholder="e.g. Backend"
                      />
                    </label>
                  </div>
                )
              })()}
            <fieldset className="nexus-planning-dependencies">
              <legend>Dependencies</legend>
              <p>
                {selectedWorkItem.parentWorkItemId
                  ? 'Select sibling work in this phase that must be completed first.'
                  : 'Select work that must be completed before this item.'}
              </p>
              <div>
                {ws.workItems
                  .filter((item) => item.id !== selectedWorkItem.id)
                  // The parent is deliberately absent: it only finishes once its
                  // subtasks do, so depending on it would wait forever.
                  .filter(
                    (item) =>
                      !selectedWorkItem.parentWorkItemId ||
                      (item.parentWorkItemId === selectedWorkItem.parentWorkItemId &&
                        item.subtaskPhaseNumber === selectedWorkItem.subtaskPhaseNumber)
                  )
                  .map((item) => (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        checked={ws.editDependencyIds.includes(item.id)}
                        onChange={(event) =>
                          ws.setEditDependencyIds((current) =>
                            event.target.checked
                              ? [...current, item.id]
                              : current.filter((id) => id !== item.id)
                          )
                        }
                      />
                      <span>
                        <strong>{item.title}</strong>
                        <small>
                          {COLUMNS.find((column) => column.status === item.status)?.label}
                        </small>
                      </span>
                    </label>
                  ))}
                {ws.workItems.length === 1 && (
                  <div className="nexus-planning-dependencies-empty">
                    Add another task to set up a dependency.
                  </div>
                )}
              </div>
            </fieldset>
            <section className="nexus-planning-linked-decisions">
              <header className="nexus-planning-linked-decisions-header">
                <div>
                  <strong>Linked decisions</strong>
                  <p>Architectural and project decisions related to this task.</p>
                </div>
                <div className="nexus-planning-linked-decisions-actions">
                  {features.ai && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-ai"
                      disabled={ws.busy}
                      onClick={() => void ws.draftAIDecision(selectedWorkItem.id)}
                    >
                      Draft with AI…
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={ws.busy}
                    onClick={() => ws.openDecisionCreate(selectedWorkItem.id)}
                  >
                    + Record…
                  </button>
                </div>
              </header>
              <div className="nexus-planning-linked-decisions-list">
                {ws.decisions
                  .filter((d) => d.linkedWorkItemIds.includes(selectedWorkItem.id))
                  .map((decision) => (
                    <div key={decision.id} className="nexus-planning-linked-decision-item">
                      <div className="nexus-planning-linked-decision-meta">
                        <span className="nexus-planning-decision-date">{decision.date}</span>
                        <strong>{decision.title}</strong>
                      </div>
                      <p>{decision.decision}</p>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          ws.closeWorkItem()
                          ws.setWorkspaceView('decisions')
                          ws.openDecisionEdit(decision)
                        }}
                      >
                        View / Edit
                      </button>
                    </div>
                  ))}
                {ws.decisions.filter((d) => d.linkedWorkItemIds.includes(selectedWorkItem.id))
                  .length === 0 && (
                  <div className="nexus-planning-dependencies-empty">
                    No decisions linked to this task.
                  </div>
                )}
              </div>
            </section>
            <WorkItemSourcesSection ws={ws} workItem={selectedWorkItem} />
            <WorkItemAttachmentsSection workItem={selectedWorkItem} />
          </div>
          <footer>
            <span>Created {new Date(selectedWorkItem.createdAt).toLocaleDateString()}</span>
            {ws.pendingLibraryChanges?.workItemId === selectedWorkItem.id && (
              <span>Re-linked sources and attachments are recorded when you save.</span>
            )}
            <div>
              <button type="button" className="btn btn-secondary" onClick={ws.closeWorkItem}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={ws.busy}>
                {ws.busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </footer>
        </form>
      </aside>

      {reportOpen && ws.selectedHarnessTask && (
        <AgentReportModal task={ws.selectedHarnessTask} onClose={() => setReportOpen(false)} />
      )}
      {commitMessage !== null && selectedHarnessSession?.workspace && (
        <ModalBackdrop
          className="nexus-planning-modal-backdrop nexus-planning-commit-modal-backdrop"
          onClose={() => setCommitMessage(null)}
          canDismiss={!ws.busy}
        >
          <section
            className="nexus-planning-modal nexus-planning-commit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-commit-workspace-title"
          >
            <header>
              <div>
                <span className="nexus-planning-eyebrow">Agent workspace</span>
                <h2 id="planning-commit-workspace-title">Accept changes</h2>
              </div>
              <button
                aria-label="Close commit dialog"
                type="button"
                disabled={ws.busy}
                onClick={() => setCommitMessage(null)}
              >
                ×
              </button>
            </header>
            <form
              onSubmit={async (event) => {
                event.preventDefault()
                if (!commitMessage.trim()) return
                const committed = await ws.commitSelectedSession(commitMessage.trim())
                if (!committed) return
                setCommitMessage(null)
                void ws.mergeSelectedSession()
              }}
            >
              <div className="nexus-planning-modal-body">
                <p>
                  {BRAND.name} commits every current change in this agent workspace only. Your
                  folder is not changed.
                  <details>
                    <summary>Details</summary>
                    Branch <code>{selectedHarnessSession.workspace.branchName}</code>
                  </details>
                </p>
                <label>
                  Describe this change
                  <input
                    autoFocus
                    value={commitMessage}
                    onChange={(event) => setCommitMessage(event.target.value)}
                    required
                  />
                </label>
              </div>
              <footer>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCommitMessage(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={ws.busy || !commitMessage.trim()}
                >
                  Continue
                </button>
              </footer>
            </form>
          </section>
        </ModalBackdrop>
      )}
    </ModalBackdrop>
  )
}
