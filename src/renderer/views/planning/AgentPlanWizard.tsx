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
import { BRAND } from '@shared/brand'
import { AiByline, AiWarnings } from '../../components/AiByline'
import {
  Button,
  Checkbox,
  Dialog,
  InlineAlert,
  ProgressBar,
  Spinner,
  TextArea,
  VisuallyHidden
} from '../../ui'
import { Check, ChevronLeft, ChevronRight, Icon } from '../../ui/icons'
import { LibrarySourcesStep } from './LibrarySourcesStep'
import './planning-dialogs.css'
import './AgentPlanWizard.css'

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

  const stage = stageOf(step)
  const phasesDone = job ? job.phases.filter((phase) => phase.status === 'done').length : 0

  const footer = (
    <>
      {step === 'sources' && (
        <>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" iconEnd={ChevronRight} onClick={() => setStep('master-plan')}>
            Next
          </Button>
        </>
      )}
      {step === 'master-plan' && (
        <>
          <Button icon={ChevronLeft} onClick={() => setStep('sources')} disabled={busy}>
            Back
          </Button>
          {!masterPlan ? (
            <Button variant="ai" loading={busy} onClick={() => void generateMasterPlan()}>
              Draft the plan
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={busy}
              disabled={includedPhaseCount === 0}
              disabledReason="Include at least one phase"
              onClick={() => void approveMasterPlanAndSplit()}
            >
              {`Approve and split ${plural(includedPhaseCount, 'phase')}`}
            </Button>
          )}
        </>
      )}
      {step === 'splitting' && job && (
        <>
          <Button icon={ChevronLeft} onClick={() => void cancelSplit()}>
            {job.status === 'running' ? 'Stop splitting' : 'Back'}
          </Button>
          {taskSplit && (
            <Button iconEnd={ChevronRight} onClick={() => setStep('task-split')}>
              Next
            </Button>
          )}
          <Button variant="primary" onClick={close}>
            Close and keep it running
          </Button>
        </>
      )}
      {step === 'task-split' && (
        <>
          <Button icon={ChevronLeft} onClick={() => setStep('splitting')} disabled={busy || !job}>
            Back
          </Button>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={includedCount === 0}
            disabledReason="Tick at least one task"
            onClick={() => void createTasks()}
          >
            {`Create ${plural(includedCount, 'task')}`}
          </Button>
        </>
      )}
      {step === 'done' && (
        <Button variant="primary" onClick={close}>
          Close
        </Button>
      )}
    </>
  )

  return (
    <Dialog
      open
      size="lg"
      onClose={close}
      canDismiss={!busy}
      closeOnBackdrop={false}
      title={`Plan "${goal.title}" and split it into tasks`}
      description={STAGE_DESCRIPTION[stage]}
      footer={footer}
      className="plan-wizard"
    >
      <div className="dialog-form">
        <ol className="plan-wizard__steps" aria-label="Steps">
          {STAGES.map((name, index) => {
            const position = STAGES.indexOf(stage)
            const state = index < position ? 'done' : index === position ? 'current' : 'next'
            return (
              <li
                key={name}
                className={`plan-wizard__step is-${state}`}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                <span className="plan-wizard__step-number" aria-hidden="true">
                  {state === 'done' ? <Icon icon={Check} /> : index + 1}
                </span>
                <span>{name}</span>
                {state === 'done' && <VisuallyHidden>(done)</VisuallyHidden>}
              </li>
            )
          })}
        </ol>

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {step === 'sources' && (
          <LibrarySourcesStep
            projectId={goal.projectId}
            selectedIds={sourceIds}
            onChange={setSourceIds}
            disabled={busy}
          />
        )}

        {step === 'master-plan' && !masterPlan && (
          <p>
            {BRAND.aiName} drafts a plan for this goal: a summary, an audit against the work that
            already exists, rules every task must keep, and a list of phases. No tasks yet: you
            approve the plan before the longer task split runs.
          </p>
        )}

        {step === 'master-plan' && masterPlan && (
          <>
            <AiByline model={masterPlan.model} at={masterPlan.generatedAt} />
            <AiWarnings warnings={masterPlan.warnings} />
            <TextArea
              label="Summary"
              value={summary}
              rows={3}
              disabled={busy}
              onChange={(event) => setSummary(event.target.value)}
            />
            {auditFindings.length > 0 && (
              <section className="dialog-section">
                <h3 className="dialog-section__title">What already exists</h3>
                <ul className="dialog-list">
                  {auditFindings.map((finding, index) => (
                    <li key={`audit-${index}`}>{finding}</li>
                  ))}
                </ul>
              </section>
            )}
            {nonNegotiableRules.length > 0 && (
              <section className="dialog-section">
                <h3 className="dialog-section__title">Rules every task keeps</h3>
                <ul className="dialog-list">
                  {nonNegotiableRules.map((rule, index) => (
                    <li key={`rule-${index}`}>{rule}</li>
                  ))}
                </ul>
              </section>
            )}
            <fieldset className="dialog-checklist__fieldset">
              <legend>Phases</legend>
              {masterPlan.phases.map((phase) => (
                <Checkbox
                  key={phase.code}
                  label={`${phase.code} · ${phase.name}`}
                  hint={phase.objective}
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
              ))}
            </fieldset>
          </>
        )}

        {step === 'splitting' && job && (
          <>
            <p>
              Each phase is split in turn, seeded with what the earlier phases already planned. It
              runs in the background: you can close this window, and you are told as each phase
              lands.
            </p>
            <ProgressBar
              label="Phases split"
              showLabel
              value={phasesDone}
              max={Math.max(job.phases.length, 1)}
              valueText={`${phasesDone} of ${plural(job.phases.length, 'phase')}`}
            />
            <ol className="plan-wizard__phases">
              {job.phases.map((phase) => (
                <li key={phase.code} data-status={phase.status}>
                  <span className="plan-wizard__code">{phase.code}</span>
                  <strong>{phase.name}</strong>
                  <span className="plan-wizard__phase-state">
                    {phase.status === 'pending' && 'Waiting'}
                    {phase.status === 'running' && (
                      <>
                        <Spinner size="sm" /> Planning…
                      </>
                    )}
                    {phase.status === 'done' && plural(phase.taskCount, 'task')}
                    {phase.status === 'failed' && (phase.error ?? 'Failed')}
                  </span>
                  {phase.status === 'failed' && (
                    <Button size="sm" onClick={() => void retryPhase(phase.code)}>
                      Retry this phase
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}

        {step === 'task-split' && taskSplit && (
          <>
            <AiByline model={taskSplit.model} at={taskSplit.generatedAt} />
            <p>
              Untick anything you don&apos;t want created. A task that relies on an unticked one
              loses that link.
            </p>
            <AiWarnings warnings={taskSplit.warnings ?? []} />
            <PlanTaskTree
              projectId={goal.projectId}
              phases={taskSplit.phases}
              edits={edits}
              onToggle={toggleNode}
              onEdit={editNode}
              disabled={busy}
            />
          </>
        )}

        {step === 'done' && createdItems && (
          <>
            <InlineAlert tone="success" title={`Created ${plural(createdItems.length, 'task')}`}>
              Tasks with nothing left to wait for were queued straight away; the rest queue on
              their own once the tasks they depend on are done.
            </InlineAlert>
            <ul className="dialog-list">
              {createdItems.map((item) => (
                <li key={item.id}>
                  <span className="plan-wizard__code">{item.taskCode}</span> {item.title}
                  {item.linkedHarnessTaskId ? ' · queued' : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  )
}

const STAGES = ['Sources', 'Plan', 'Tasks', 'Review'] as const
type Stage = (typeof STAGES)[number]

const STAGE_DESCRIPTION: Record<Stage, string> = {
  Sources: 'Choose what Nexus AI reads while it plans.',
  Plan: 'Review the plan and the phases before any task is written.',
  Tasks: 'The phases are being split into tasks.',
  Review: 'Check the tasks, then create them.'
}

/** Which of the four steps a wizard state belongs to. */
function stageOf(step: WizardStep): Stage {
  if (step === 'sources') return 'Sources'
  if (step === 'master-plan') return 'Plan'
  if (step === 'splitting') return 'Tasks'
  return 'Review'
}
