import { useState } from 'react'
import type { AIMasterPlanDraft, AITaskSplitDraft, PlanningWorkItem } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  flattenPlanTaskNodes,
  initialPlanTaskTreeEdits,
  PlanTaskTree,
  type PlanTaskTreeEdit,
  type PlanTaskTreeEdits
} from './PlanTaskTree'

type WizardStep = 'master-plan' | 'task-split' | 'done'

export function AgentPlanWizard({ ws }: { ws: PlanningWorkspace }) {
  const goal = ws.agentPlanGoal
  const [step, setStep] = useState<WizardStep>('master-plan')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [masterPlan, setMasterPlan] = useState<AIMasterPlanDraft | null>(null)
  const [summary, setSummary] = useState('')
  const [auditFindings, setAuditFindings] = useState<string[]>([])
  const [nonNegotiableRules, setNonNegotiableRules] = useState<string[]>([])
  const [phaseIncluded, setPhaseIncluded] = useState<Map<string, boolean>>(new Map())

  const [taskSplit, setTaskSplit] = useState<AITaskSplitDraft | null>(null)
  const [edits, setEdits] = useState<PlanTaskTreeEdits>(new Map())
  const [createdItems, setCreatedItems] = useState<PlanningWorkItem[] | null>(null)

  if (!goal) return null

  const reset = () => {
    setStep('master-plan')
    setMasterPlan(null)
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
      const result = await window.nexusAPI.generateAIMasterPlan(goal.projectId, goal.id)
      if (!result.ok) throw new Error(result.error)
      setMasterPlan(result.value)
      setSummary(result.value.summary)
      setAuditFindings(result.value.auditFindings)
      setNonNegotiableRules(result.value.nonNegotiableRules)
      setPhaseIncluded(new Map(result.value.phases.map((phase) => [phase.code, true])))
    } catch (planError) {
      setError(planError instanceof Error ? planError.message : 'Failed to generate master plan')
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
      if (!approveResult.ok) throw new Error(approveResult.error)
      const splitResult = await window.nexusAPI.generateAITaskSplit(
        goal.projectId,
        goal.id,
        masterPlan.draftId
      )
      if (!splitResult.ok) throw new Error(splitResult.error)
      setTaskSplit(splitResult.value)
      setEdits(initialPlanTaskTreeEdits(splitResult.value.phases.flatMap((phase) => phase.tasks)))
      setStep('task-split')
    } catch (splitError) {
      setError(splitError instanceof Error ? splitError.message : 'Failed to split into tasks')
    } finally {
      setBusy(false)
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
          reliesOn: node.reliesOn,
          priority: edit.priority
        }
      })
      const result = await window.nexusAPI.createAgentPlanTasks(
        goal.projectId,
        goal.id,
        taskSplit.draftId,
        null,
        { phases: taskSplit.phases.map(({ code, name }) => ({ code, name })), nodes }
      )
      if (!result.ok) throw new Error(result.error)
      setCreatedItems(result.value)
      setStep('done')
      await ws.loadPlanning()
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to create plan tasks')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="nexus-planning-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) close()
      }}
    >
      <section
        className="nexus-planning-modal nexus-planning-ai-review nexus-agent-plan-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-plan-wizard-title"
      >
        <header>
          <div>
            <span className="nexus-planning-eyebrow">
              AGENT PLAN &amp; SPLIT · STEP {stepNumber(step)} / 4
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

          {step === 'task-split' && taskSplit && (
            <div className="nexus-agent-plan-wizard-review">
              <p>
                Review the generated tasks as a tree. Uncheck anything you don't want created; a
                relies-on reference to an unchecked task is dropped automatically.
              </p>
              <PlanTaskTree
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
                Created {createdItems.length} work item{createdItems.length === 1 ? '' : 's'}. Items
                with no unmet dependencies were queued immediately; the rest were created and will
                queue automatically once their blockers clear.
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
                {busy ? 'Splitting…' : 'Approve & split into tasks'}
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
    </div>
  )
}

function stepNumber(step: WizardStep): number {
  if (step === 'master-plan') return 1
  if (step === 'task-split') return 3
  return 4
}
