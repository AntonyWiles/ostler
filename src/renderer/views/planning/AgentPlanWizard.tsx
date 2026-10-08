import { plural } from '@shared/plural'
import { useCallback, useEffect, useState } from 'react'
import type {
  AIMasterPlanDraft,
  AITaskSplitDraft,
  PlanningWorkItem,
  TaskSplitJob
} from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { assertResult } from '../../utils/unwrap-result'
import {
  flattenPlanTaskNodes,
  initialPlanTaskTreeEdits,
  PlanTaskTree,
  type PlanTaskTreeEdit,
  type PlanTaskTreeEdits
} from './PlanTaskTree'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { LibrarySourcesStep } from './LibrarySourcesStep'

type WizardStep = 'sources' | 'master-plan' | 'splitting' | 'task-split' | 'done'

export function AgentPlanWizard({ ws }: { ws: PlanningWorkspace }) {
  const goal = ws.agentPlanGoal
  const [step, setStep] = useState<WizardStep>('sources')
  // Library items chosen for this plan (Always items are added by main).
  const [sourceIds, setSourceIds] = useState<string[]>(ws.agentPlanSourceIds)
  useEffect(() => {
    setSourceIds(ws.agentPlanSourceIds)
  }, [goal?.id, ws.agentPlanSourceIds])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [masterPlan, setMasterPlan] = useState<AIMasterPlanDraft | null>(null)
  const [summary, setSummary] = useState('')
  const [auditFindings, setAuditFindings] = useState<string[]>([])
  const [nonNegotiableRules, setNonNegotiableRules] = useState<string[]>([])
  const [phaseIncluded, setPhaseIncluded] = useState<Map<string, boolean>>(new Map())

  const [job, setJob] = useState<TaskSplitJob | null>(null)
  const [taskSplit, setTaskSplit] = useState<AITaskSplitDraft | null>(null)
  const [edits, setEdits] = useState<PlanTaskTreeEdits>(new Map())
  const [createdItems, setCreatedItems] = useState<PlanningWorkItem[] | null>(null)

  // Loads the finished draft a completed job produced and moves on to review.
  const adoptFinishedJob = useCallback(
    async (finished: TaskSplitJob) => {
      if (!finished.draftId) return
      try {
        const result = await window.nexusAPI.getAITaskSplitDraft(
          finished.projectId,
          finished.draftId
        )
        assertResult(result)
        setTaskSplit(result.value)
        setEdits(initialPlanTaskTreeEdits(result.value.phases.flatMap((phase) => phase.tasks)))
        setStep('task-split')
      } catch (draftError) {
        setError(
          draftError instanceof Error
            ? draftError.message
            : "Couldn't load the finished split. Try again."
        )
      }
    },
    [setEdits, setError, setStep, setTaskSplit]
  )

  // The split runs in the background, so the wizard may be reopened mid-run or
  // after it finished. Pick the job back up rather than starting a second one.
  useEffect(() => {
    if (!goal) return
    let active = true
    void (async () => {
      const result = await window.nexusAPI.getAITaskSplitJob(goal.projectId, goal.id)
      if (!active || !result.ok || !result.value) return
      const existing = result.value
      setJob(existing)
      if (existing.status === 'running' || existing.status === 'failed') setStep('splitting')
      else if (existing.status === 'done') await adoptFinishedJob(existing)
    })()
    return () => {
      active = false
    }
  }, [goal, adoptFinishedJob])

  useEffect(() => {
    if (!goal) return undefined
    return window.nexusAPI.onTaskSplitProgress((incoming) => {
      if (incoming.projectId !== goal.projectId || incoming.goalId !== goal.id) return
      setJob(incoming)
      if (incoming.status === 'failed') setError(incoming.error)
      if (incoming.status === 'done') void adoptFinishedJob(incoming)
    })
  }, [goal, adoptFinishedJob])

  if (!goal) return null

  const reset = () => {
    setStep('sources')
    setMasterPlan(null)
    setJob(null)
    setTaskSplit(null)
    setEdits(new Map())
    setCreatedItems(null)
    setError(null)
  }

  const close = () => {
    reset()
    ws.closeAgentPlanWizard()
  }

  const generateMasterPlan = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.generateAIMasterPlan(goal.projectId, goal.id, sourceIds)
      assertResult(result)
      setMasterPlan(result.value)
      setSummary(result.value.summary)
      setAuditFindings(result.value.auditFindings)
      setNonNegotiableRules(result.value.nonNegotiableRules)
      setPhaseIncluded(new Map(result.value.phases.map((phase) => [phase.code, true])))
    } catch (planError) {
      setError(
        planError instanceof Error ? planError.message : "Couldn't generate the plan. Try again."
      )
    } finally {
      setBusy(false)
    }
  }

  const approveMasterPlanAndSplit = async () => {
    if (!masterPlan) return
    setBusy(true)
    setError(null)
    try {
      const phases = masterPlan.phases.map((phase) => ({
        ...phase,
        included: phaseIncluded.get(phase.code) ?? true
      }))
      const approveResult = await window.nexusAPI.approveAIMasterPlan(
        goal.projectId,
        goal.id,
        masterPlan.draftId,
        { summary, auditFindings, nonNegotiableRules, phases }
      )
      assertResult(approveResult)
      // Returns as soon as the job starts; phases arrive over the progress channel.
      const startResult = await window.nexusAPI.startAITaskSplit(
        goal.projectId,
        goal.id,
        masterPlan.draftId,
        sourceIds
      )
      assertResult(startResult)
      setJob(startResult.value)
      setStep('splitting')
    } catch (splitError) {
      setError(
        splitError instanceof Error ? splitError.message : "Couldn't split into tasks. Try again."
      )
    } finally {
      setBusy(false)
    }
  }

  const retryPhase = async (phaseCode: string) => {
    if (!job) return
    setError(null)
    try {
      const result = await window.nexusAPI.retryAITaskSplitPhase(job.jobId, phaseCode)
      assertResult(result)
      setJob(result.value)
    } catch (retryError) {
      setError(
        retryError instanceof Error ? retryError.message : "Couldn't retry that phase. Try again."
      )
    }
  }

  const cancelSplit = async () => {
    if (!job) return
    try {
      const result = await window.nexusAPI.cancelAITaskSplit(job.jobId)
      assertResult(result)
      setJob(result.value)
      setStep('master-plan')
    } catch (cancelError) {
      setError(
        cancelError instanceof Error ? cancelError.message : "Couldn't cancel the split. Try again."
      )
    }
  }

  const toggleNode = (code: string, included: boolean) => {
    setEdits((current) => {
      const next = new Map(current)
      const edit = next.get(code)
      if (edit) next.set(code, { ...edit, included })
      return next
    })
  }

  const editNode = (code: string, patch: Partial<PlanTaskTreeEdit>) => {
    setEdits((current) => {
      const next = new Map(current)
      const edit = next.get(code)
      if (edit) next.set(code, { ...edit, ...patch })
      return next
    })
  }

  const includedCount = [...edits.values()].filter((edit) => edit.included).length
  // The split runs one AI call per included phase, so the wait scales with them.
  const includedPhaseCount = [...phaseIncluded.values()].filter(Boolean).length

  const createTasks = async () => {
    if (!taskSplit) return
    setBusy(true)
    setError(null)
    try {
      const allNodes = flattenPlanTaskNodes(taskSplit.phases.flatMap((phase) => phase.tasks))
      const nodes = allNodes.map((node) => {
        const edit = edits.get(node.code)!
        return {
          code: node.code,
          included: edit.included,
          title: edit.title,
          context: node.context,
          task: edit.task,
          constraints: node.constraints,
          acceptanceCriteria: node.acceptanceCriteria,
          outOfScope: node.outOfScope,
          preconditions: node.preconditions,
          references: node.references,
          deliverables: node.deliverables,
          reliesOn: node.reliesOn,
          priority: edit.priority,
          attachments: edit.attachments
        }
      })
      const result = await window.nexusAPI.createAgentPlanTasks(
        goal.projectId,
        goal.id,
        taskSplit.draftId,
        null,
        { phases: taskSplit.phases.map(({ code, name }) => ({ code, name })), nodes }
      )
      assertResult(result)
      setCreatedItems(result.value)
      setStep('done')
      await ws.loadPlanning()
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Couldn't create plan tasks. Try again."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalBackdrop className="nexus-planning-modal-backdrop" onClose={close} canDismiss={!busy}>
      <section
        className="nexus-planning-modal nexus-planning-ai-review nexus-agent-plan-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-plan-wizard-title"
      >
        <header>
          <div>
            <span className="nexus-planning-eyebrow">
              AGENT PLAN &amp; SPLIT · STEP {stepNumber(step)} / 5
            </span>
            <h2 id="agent-plan-wizard-title">Agent plan for “{goal.title}”</h2>
          </div>
          <button aria-label="Close agent plan wizard" onClick={close} disabled={busy}>
            ×
          </button>
        </header>

        <div className="nexus-planning-ai-review-body">
          {error && (
            <div className="nexus-planning-error" role="alert">
              {error}
            </div>
          )}

          {step === 'sources' && (
            <LibrarySourcesStep
              projectId={goal.projectId}
              selectedIds={sourceIds}
              onChange={setSourceIds}
              disabled={busy}
            />
          )}

          {step === 'master-plan' && !masterPlan && (
            <div className="nexus-agent-plan-wizard-intro">
              <p>
                Nexus will draft a master plan for this goal: a summary, an audit against existing
                work, non-negotiable rules, and a phase list — no tasks yet. Review and approve it
                before the (more expensive) full task split runs.
              </p>
              <button
                className="btn btn-primary btn-ai"
                onClick={() => void generateMasterPlan()}
                disabled={busy}
              >
                {busy ? 'Drafting…' : 'Draft master plan'}
              </button>
            </div>
          )}

          {step === 'master-plan' && masterPlan && (
            <div className="nexus-agent-plan-wizard-master-plan">
              <label className="nexus-agent-plan-field">
                <span>Summary</span>
                <textarea
                  value={summary}
                  rows={3}
                  disabled={busy}
                  onChange={(event) => setSummary(event.target.value)}
                />
              </label>
              {auditFindings.length > 0 && (
                <div className="nexus-agent-plan-list">
                  <span>Audit findings</span>
                  <ul>
                    {auditFindings.map((finding, index) => (
                      <li key={`audit-${index}`}>{finding}</li>
                    ))}
                  </ul>
                </div>
              )}
              {masterPlan.warnings.length > 0 && (
                <div className="nexus-agent-plan-list">
                  <span>Warnings</span>
                  <ul>
                    {masterPlan.warnings.map((warning, index) => (
                      <li key={`warning-${index}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              {nonNegotiableRules.length > 0 && (
                <div className="nexus-agent-plan-list nexus-agent-plan-rules">
                  <span>Non-negotiable rules (read-only)</span>
                  <ul>
                    {nonNegotiableRules.map((rule, index) => (
                      <li key={`rule-${index}`}>{rule}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="nexus-agent-plan-list">
                <span>Phases</span>
                <ul className="nexus-agent-plan-phase-list">
                  {masterPlan.phases.map((phase) => (
                    <li key={phase.code}>
                      <label>
                        <input
                          type="checkbox"
                          checked={phaseIncluded.get(phase.code) ?? true}
                          disabled={busy}
                          onChange={(event) =>
                            setPhaseIncluded((current) => {
                              const next = new Map(current)
                              next.set(phase.code, event.target.checked)
                              return next
                            })
                          }
                        />
                        <span className="nexus-plan-task-tree-code">{phase.code}</span>
                        <strong>{phase.name}</strong>
                      </label>
                      <p>{phase.objective}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {step === 'splitting' && job && (
            <div className="nexus-agent-plan-wizard-progress">
              <p>
                Splitting one phase at a time, each seeded with what the earlier phases already
                planned. This runs in the background — you can close this window and you'll be
                notified as each phase lands.
              </p>
              <ol className="nexus-agent-plan-progress-list">
                {job.phases.map((phase) => (
                  <li key={phase.code} data-status={phase.status}>
                    <span className="nexus-plan-task-tree-code">{phase.code}</span>
                    <strong>{phase.name}</strong>
                    <span className="nexus-agent-plan-progress-status">
                      {phase.status === 'pending' && 'Waiting'}
                      {phase.status === 'running' && 'Planning…'}
                      {phase.status === 'done' &&
                        `${phase.taskCount} task${phase.taskCount === 1 ? '' : 's'}`}
                      {phase.status === 'failed' && (phase.error ?? 'Failed')}
                    </span>
                    {phase.status === 'failed' && (
                      <button
                        className="btn btn-secondary"
                        onClick={() => void retryPhase(phase.code)}
                      >
                        Retry this phase
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {step === 'task-split' && taskSplit && (
            <div className="nexus-agent-plan-wizard-review">
              <p>
                Review the generated tasks as a tree. Uncheck anything you don't want created; a
                relies-on reference to an unchecked task is dropped automatically.
              </p>
              {(taskSplit.warnings ?? []).length > 0 && (
                <div className="nexus-agent-plan-list">
                  <span>Warnings</span>
                  <ul>
                    {(taskSplit.warnings ?? []).map((warning, index) => (
                      <li key={`warning-${index}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              <PlanTaskTree
                projectId={goal.projectId}
                phases={taskSplit.phases}
                edits={edits}
                onToggle={toggleNode}
                onEdit={editNode}
                disabled={busy}
              />
            </div>
          )}

          {step === 'done' && createdItems && (
            <div className="nexus-agent-plan-wizard-done">
              <p>
                Created {plural(createdItems.length, 'task')}. Tasks with nothing left to wait for
                were queued straight away; the rest will queue on their own once the tasks they
                depend on are done.
              </p>
              <ul>
                {createdItems.map((item) => (
                  <li key={item.id}>
                    <span className="nexus-plan-task-tree-code">{item.taskCode}</span> {item.title}
                    {item.linkedHarnessTaskId ? ' · queued' : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <footer>
          {step === 'sources' && (
            <>
              <button className="btn btn-secondary" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={() => setStep('master-plan')}>
                Next: master plan
              </button>
            </>
          )}
          {step === 'master-plan' && !masterPlan && (
            <button
              className="btn btn-secondary"
              onClick={() => setStep('sources')}
              disabled={busy}
            >
              Back to sources
            </button>
          )}
          {step === 'master-plan' && masterPlan && (
            <>
              <button className="btn btn-secondary" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button
                className="btn btn-primary btn-ai"
                onClick={() => void approveMasterPlanAndSplit()}
                disabled={busy || [...phaseIncluded.values()].every((included) => !included)}
              >
                {busy
                  ? 'Starting…'
                  : `Approve & split ${includedPhaseCount} phase${includedPhaseCount === 1 ? '' : 's'}`}
              </button>
            </>
          )}
          {step === 'splitting' && job && (
            <>
              <button className="btn btn-secondary" onClick={() => void cancelSplit()}>
                {job.status === 'running' ? 'Stop splitting' : 'Back'}
              </button>
              <button className="btn btn-primary" onClick={close}>
                Close — keep it running
              </button>
            </>
          )}
          {step === 'task-split' && (
            <>
              <button className="btn btn-secondary" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => void createTasks()}
                disabled={busy || includedCount === 0}
              >
                {busy
                  ? 'Creating…'
                  : `Done — create ${includedCount} task${includedCount === 1 ? '' : 's'}`}
              </button>
            </>
          )}
          {step === 'done' && (
            <button className="btn btn-primary" onClick={close}>
              Close
            </button>
          )}
        </footer>
      </section>
    </ModalBackdrop>
  )
}

function stepNumber(step: WizardStep): number {
  if (step === 'sources') return 1
  if (step === 'master-plan') return 2
  if (step === 'splitting') return 3
  if (step === 'task-split') return 4
  return 5
}
