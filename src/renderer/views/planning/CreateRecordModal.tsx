import type { PlanningPriority, PlanningWorkItemStatus, RendererProject } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { COLUMNS, type CreateMode, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { Button, Checkbox, DateField, Dialog, Select, TextArea, TextField } from '../../ui'
import { DecisionFields, type DecisionDraftFields } from './DecisionFields'
import './planning-dialogs.css'

const COPY: Record<
  NonNullable<CreateMode>,
  { title: string; description: string; submit: string }
> = {
  goal: {
    title: 'New goal',
    description: 'An outcome you are after. Milestones and tasks hang from it.',
    submit: 'Create goal'
  },
  milestone: {
    title: 'New milestone',
    description: 'A point you deliver by. Link tasks to it to measure progress.',
    submit: 'Create milestone'
  },
  decision: {
    title: 'New decision',
    description: 'What was chosen and why, so nobody has to guess it later.',
    submit: 'Save decision'
  },
  'work-item': {
    title: 'New task',
    description: 'A step of the project that one person or agent can finish.',
    submit: 'Create task'
  }
}

const FORM_ID = 'create-planning-record'

/** The create dialog for goals, milestones, decisions and tasks. */
export function CreateRecordModal({
  ws,
  selectedProject
}: {
  ws: PlanningWorkspace
  selectedProject: RendererProject | undefined
}) {
  const features = useFeatures()
  if (!ws.createMode) return null
  const copy = COPY[ws.createMode]

  const decision: DecisionDraftFields = {
    title: ws.decisionTitle,
    date: ws.decisionDate,
    context: ws.decisionContext,
    decision: ws.decisionBody,
    alternativesConsidered: ws.decisionAlternatives,
    consequences: ws.decisionConsequences,
    linkedWorkItemIds: ws.decisionLinkedWorkItemIds
  }
  const changeDecision = (patch: Partial<DecisionDraftFields>) => {
    if (patch.title !== undefined) ws.setDecisionTitle(patch.title)
    if (patch.date !== undefined) ws.setDecisionDate(patch.date)
    if (patch.context !== undefined) ws.setDecisionContext(patch.context)
    if (patch.decision !== undefined) ws.setDecisionBody(patch.decision)
    if (patch.alternativesConsidered !== undefined)
      ws.setDecisionAlternatives(patch.alternativesConsidered)
    if (patch.consequences !== undefined) ws.setDecisionConsequences(patch.consequences)
    if (patch.linkedWorkItemIds !== undefined)
      ws.setDecisionLinkedWorkItemIds(patch.linkedWorkItemIds)
  }

  return (
    <Dialog
      open
      size={ws.createMode === 'decision' || ws.createMode === 'work-item' ? 'lg' : 'md'}
      onClose={ws.closeCreate}
      canDismiss={!ws.busy}
      closeOnBackdrop={false}
      title={copy.title}
      description={
        selectedProject ? `${copy.description} In ${selectedProject.name}.` : copy.description
      }
      footer={
        <>
          <Button onClick={ws.closeCreate} disabled={ws.busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={FORM_ID} loading={ws.busy}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        className="dialog-form"
        onSubmit={(event) => void ws.createPlanningRecord(event)}
      >
        {ws.createMode === 'goal' && (
          <>
            <TextField
              label="Goal title"
              data-autofocus
              value={ws.goalTitle}
              onChange={(event) => ws.setGoalTitle(event.target.value)}
              placeholder="What outcome are you after?"
              required
            />
            <TextArea
              label="Outcome"
              hint="What success changes."
              rows={4}
              value={ws.goalOutcome}
              onChange={(event) => ws.setGoalOutcome(event.target.value)}
            />
          </>
        )}
        {ws.createMode === 'milestone' && (
          <>
            <TextField
              label="Milestone name"
              data-autofocus
              value={ws.milestoneName}
              onChange={(event) => ws.setMilestoneName(event.target.value)}
              placeholder="A meaningful delivery point"
              required
            />
            <TextArea
              label="Outcome"
              rows={3}
              value={ws.milestoneOutcome}
              onChange={(event) => ws.setMilestoneOutcome(event.target.value)}
            />
            <div className="dialog-form__row">
              <Select
                label="Goal"
                value={ws.milestoneGoalId}
                onChange={(event) => ws.setMilestoneGoalId(event.target.value)}
                options={[
                  { value: '', label: 'No goal' },
                  ...ws.goals.map((goal) => ({ value: goal.id, label: goal.title }))
                ]}
              />
              <DateField
                label="Due date"
                value={ws.milestoneTargetDate}
                onChange={ws.setMilestoneTargetDate}
              />
            </div>
          </>
        )}
        {ws.createMode === 'decision' && (
          <DecisionFields value={decision} onChange={changeDecision} workItems={ws.workItems} />
        )}
        {ws.createMode === 'work-item' && (
          <>
            <TextField
              label="Title"
              data-autofocus
              value={ws.itemTitle}
              onChange={(event) => ws.setItemTitle(event.target.value)}
              placeholder="A bounded piece of work"
              required
            />
            <TextArea
              label="Description"
              hint="Scope, context and constraints."
              rows={4}
              value={ws.itemDescription}
              onChange={(event) => ws.setItemDescription(event.target.value)}
            />
            <div className="dialog-form__row">
              <Select
                label="Status"
                value={ws.itemStatus}
                onChange={(event) => ws.setItemStatus(event.target.value as PlanningWorkItemStatus)}
                options={COLUMNS.map((column) => ({ value: column.status, label: column.label }))}
              />
              <Select
                label="Priority"
                value={ws.itemPriority}
                onChange={(event) => ws.setItemPriority(event.target.value as PlanningPriority)}
                options={TASK_PRIORITIES.map((priority) => ({
                  value: priority,
                  label: taskPriorityLabel(priority)
                }))}
              />
            </div>
            <Select
              label="Milestone"
              value={ws.itemMilestoneId}
              onChange={(event) => ws.setItemMilestoneId(event.target.value)}
              options={[
                { value: '', label: 'No milestone' },
                ...ws.milestones.map((milestone) => ({
                  value: milestone.id,
                  label: milestone.name
                }))
              ]}
            />
            <TextField
              label="Labels"
              hint="Separate labels with commas."
              value={ws.itemLabels}
              onChange={(event) => ws.setItemLabels(event.target.value)}
              placeholder="frontend, release, documentation"
            />
            <TextArea
              label="Checklist"
              hint="One thing to check per line."
              rows={4}
              value={ws.itemCriteria}
              onChange={(event) => ws.setItemCriteria(event.target.value)}
            />
            {features.agents && (
              <Checkbox
                label="Hand on to the same agent"
                hint="Once this is queued, an agent that finishes another task can pick it up straight away in the same agent run."
                checked={ws.itemAutoQueue}
                onChange={(event) => ws.setItemAutoQueue(event.target.checked)}
              />
            )}
          </>
        )}
      </form>
    </Dialog>
  )
}
