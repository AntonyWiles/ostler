import { IterationField } from '../../iterations/IterationField'
import { TaskTypeField } from '../../task-types/TaskTypeField'
import type { PlanningPriority, PlanningWorkItemStatus, RendererProject } from '@shared/ostler-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { type CreateMode, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { Button, Checkbox, DateField, Dialog, Select, TextArea, TextField } from '../../ui'
import { DecisionFields, type DecisionDraftFields } from './DecisionFields'
import { AssigneeField } from './AssigneeField'
import { MoreDetails } from './MoreDetails'
import { SuccessCriteriaEditor } from './SuccessCriteriaEditor'
import { TaskDueDateField, TaskEstimateField, TaskStartDateField } from './TaskScheduleFields'
import { WaitsOnField } from './WaitsOnField'
import { CustomFieldInput } from './CustomFieldInput'
import { TasksFromTextButton } from '../../components/tasks-from-text/TasksFromTextDialog'
import { waitsOnChoices } from './TaskDependencies'
import { dependencyCandidates } from '@shared/planning/dependencies'
import { usePeople } from '../../context/PeopleContext'
import { TaskTemplateSelect } from '../../task-templates/TaskTemplateSelect'
import { useTaskTemplates } from '../../task-templates/useTaskTemplates'
import { templateFormValues } from '@shared/task-templates'
import { fieldsForType, fillFromTypeTemplate, taskTypeOf } from '@shared/task-type-fields'
import { todayIsoDate } from '@shared/dates'
import './planning-dialogs.css'
import { t } from '@shared/i18n'

const COPY: Record<
  NonNullable<CreateMode>,
  { title: string; description: string; submit: string }
> = {
  goal: {
    get title() {
      return t('tasks:createRecordModal.newGoal')
    },
    get description() {
      return t('tasks:createRecordModal.outcomeAfterMilestonesTasks')
    },
    get submit() {
      return t('tasks:createRecordModal.createGoal')
    }
  },
  milestone: {
    get title() {
      return t('tasks:createRecordModal.newMilestone')
    },
    get description() {
      return t('tasks:createRecordModal.pointDeliverLinkTasks')
    },
    get submit() {
      return t('tasks:createRecordModal.createMilestone')
    }
  },
  decision: {
    get title() {
      return t('tasks:createRecordModal.newDecision')
    },
    get description() {
      return t('tasks:createRecordModal.whatWasChosenWhy')
    },
    get submit() {
      return t('tasks:createRecordModal.saveDecision')
    }
  },
  'work-item': {
    get title() {
      return t('tasks:createRecordModal.newTask')
    },
    get description() {
      return t('tasks:createRecordModal.stepProjectOnePerson')
    },
    get submit() {
      return t('tasks:createRecordModal.createTask')
    }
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
  const people = usePeople()
  const taskTemplates = useTaskTemplates(ws.createMode === 'work-item' ? ws.projectId : null)
  if (!ws.createMode) return null

  // A task template (N2.1) fills the form; the person can still edit it before Create.
  const chooseTemplate = (templateId: string) => {
    const template = taskTemplates.templates.find((entry) => entry.id === templateId)
    ws.applyTaskTemplate(
      template ? templateId : '',
      template
        ? templateFormValues(template.body, todayIsoDate(), {
            personIds: new Set(people.all.map((person) => person.id)),
            fields: ws.fields
          })
        : null
    )
  }
  // A type's template (N2.7b) fills the form when the type is chosen, unless
  // a template is chosen already; what the person entered wins.
  const chooseType = (typeId: string) => {
    ws.setItemTypeId(typeId)
    const templateId = taskTypeOf(ws.taskTypes, typeId)?.templateId
    const template = taskTemplates.templates.find((entry) => entry.id === templateId)
    if (ws.itemTemplateId || !template) return
    const split = (text: string, by: string) =>
      text
        .split(by)
        .map((part) => part.trim())
        .filter(Boolean)
    ws.applyTaskTemplate(
      template.id,
      fillFromTypeTemplate(
        {
          title: ws.itemTitle,
          description: ws.itemDescription,
          priority: ws.itemPriority,
          labels: split(ws.itemLabels, ','),
          acceptanceCriteria: split(ws.itemCriteria, '\n'),
          assigneeId: ws.itemAssigneeId,
          startDate: ws.itemStartDate || null,
          targetDate: ws.itemTargetDate || null,
          estimate: ws.itemEstimate,
          fieldValues: ws.itemFieldValues
        },
        templateFormValues(template.body, todayIsoDate(), {
          personIds: new Set(people.all.map((person) => person.id)),
          fields: ws.fields
        })
      )
    )
  }
  // The custom fields the chosen type shows (N2.7b); every field with no type.
  const typeFields = fieldsForType(ws.fields, taskTypeOf(ws.taskTypes, ws.itemTypeId))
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
        selectedProject
          ? t('tasks:createRecordModal.in', {
              description: copy.description,
              selectedProjectName: selectedProject.name
            })
          : copy.description
      }
      footer={
        <>
          <Button onClick={ws.closeCreate} disabled={ws.busy}>
            {t('tasks:createRecordModal.cancel')}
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
              label={t('tasks:createRecordModal.goalTitle')}
              data-autofocus
              value={ws.goalTitle}
              onChange={(event) => ws.setGoalTitle(event.target.value)}
              placeholder={t('tasks:createRecordModal.whatOutcomeAfter')}
              required
            />
            <TextArea
              label={t('tasks:createRecordModal.outcome')}
              hint={t('tasks:createRecordModal.whatSuccessChanges')}
              rows={4}
              value={ws.goalOutcome}
              onChange={(event) => ws.setGoalOutcome(event.target.value)}
            />
          </>
        )}
        {ws.createMode === 'milestone' && (
          <>
            <TextField
              label={t('tasks:createRecordModal.milestoneName')}
              data-autofocus
              value={ws.milestoneName}
              onChange={(event) => ws.setMilestoneName(event.target.value)}
              placeholder={t('tasks:createRecordModal.meaningfulDeliveryPoint')}
              required
            />
            <TextArea
              label={t('tasks:createRecordModal.outcome')}
              rows={3}
              value={ws.milestoneOutcome}
              onChange={(event) => ws.setMilestoneOutcome(event.target.value)}
            />
            <div className="dialog-form__row">
              <Select
                label={t('tasks:createRecordModal.goal')}
                value={ws.milestoneGoalId}
                onChange={(event) => ws.setMilestoneGoalId(event.target.value)}
                options={[
                  { value: '', label: t('tasks:createRecordModal.noGoal') },
                  ...ws.goals.map((goal) => ({ value: goal.id, label: goal.title }))
                ]}
              />
              <DateField
                label={t('tasks:createRecordModal.dueDate')}
                value={ws.milestoneTargetDate}
                onChange={ws.setMilestoneTargetDate}
              />
            </div>
            <SuccessCriteriaEditor
              items={ws.milestoneCriteria}
              onChange={ws.setMilestoneCriteria}
            />
          </>
        )}
        {ws.createMode === 'decision' && (
          <DecisionFields
            value={decision}
            onChange={changeDecision}
            workItems={ws.workItems}
            projectId={ws.projectId}
          />
        )}
        {ws.createMode === 'work-item' && (
          <>
            <TaskTemplateSelect
              templates={taskTemplates.templates}
              value={ws.itemTemplateId}
              onChange={chooseTemplate}
            />
            <div className="create-task__title-row">
              <TextField
                label={t('tasks:createRecordModal.title')}
                data-autofocus
                className="create-task__title"
                value={ws.itemTitle}
                onChange={(event) => ws.setItemTitle(event.target.value)}
                placeholder={t('tasks:createRecordModal.boundedPieceWork')}
                required
              />
              <TasksFromTextButton
                projectId={ws.projectId}
                visible={features.ai}
                onAdded={ws.closeCreate}
              />
            </div>
            <TextArea
              label={t('tasks:createRecordModal.description')}
              hint={t('tasks:createRecordModal.scopeContextConstraints')}
              rows={4}
              value={ws.itemDescription}
              onChange={(event) => ws.setItemDescription(event.target.value)}
            />
            <div className="dialog-form__row">
              <Select
                label={t('tasks:createRecordModal.status')}
                value={ws.itemStatus}
                onChange={(event) => ws.setItemStatus(event.target.value as PlanningWorkItemStatus)}
                options={ws.statusWords
                  .visible(ws.itemStatus)
                  .map((status) => ({ value: status, label: ws.statusWords.label(status) }))}
              />
              <Select
                label={t('tasks:createRecordModal.priority')}
                value={ws.itemPriority}
                onChange={(event) => ws.setItemPriority(event.target.value as PlanningPriority)}
                options={TASK_PRIORITIES.map((priority) => ({
                  value: priority,
                  label: taskPriorityLabel(priority)
                }))}
              />
            </div>
            <Select
              label={t('tasks:createRecordModal.milestone')}
              value={ws.itemMilestoneId}
              onChange={(event) => ws.setItemMilestoneId(event.target.value)}
              options={[
                { value: '', label: t('tasks:createRecordModal.noMilestone') },
                ...ws.milestones.map((milestone) => ({
                  value: milestone.id,
                  label: milestone.name
                }))
              ]}
            />
            <IterationField
              iterations={ws.iterations}
              value={ws.itemIterationId}
              onChange={ws.setItemIterationId}
            />
            <TaskTypeField types={ws.taskTypes} value={ws.itemTypeId} onChange={chooseType} />
            <TextField
              label={t('tasks:createRecordModal.labels')}
              hint={t('tasks:createRecordModal.separateLabelsCommas')}
              value={ws.itemLabels}
              onChange={(event) => ws.setItemLabels(event.target.value)}
              placeholder={t('tasks:createRecordModal.frontendReleaseDocumentation')}
            />
            <TextArea
              label={t('tasks:createRecordModal.checklist')}
              hint={t('tasks:createRecordModal.oneThingCheckPer')}
              rows={4}
              value={ws.itemCriteria}
              onChange={(event) => ws.setItemCriteria(event.target.value)}
            />
            <MoreDetails>
              <AssigneeField
                projectId={ws.projectId}
                value={ws.itemAssigneeId}
                onChange={ws.setItemAssigneeId}
                className="create-task__assignee"
              />
              <div className="dialog-form__row">
                <TaskStartDateField
                  value={ws.itemStartDate}
                  assigneeId={ws.itemAssigneeId}
                  onChange={ws.setItemStartDate}
                />
                <TaskDueDateField
                  value={ws.itemTargetDate}
                  assigneeId={ws.itemAssigneeId}
                  startDate={ws.itemStartDate}
                  onChange={ws.setItemTargetDate}
                />
              </div>
              <TaskEstimateField
                projectId={ws.projectId}
                value={ws.itemEstimate}
                onChange={ws.setItemEstimate}
              />
              <WaitsOnField
                heading={t('tasks:taskDependencies.waits')}
                chosen={waitsOnChoices(ws, ws.itemDependencyIds)}
                options={dependencyCandidates(
                  { id: '', parentWorkItemId: null, subtaskPhaseNumber: null },
                  ws.workItems
                )
                  .filter((candidate) => !ws.itemDependencyIds.includes(candidate.id))
                  .map((candidate) => ({ value: candidate.id, label: candidate.title }))}
                onAdd={(id) => ws.setItemDependencyIds((current) => [...current, id])}
                onRemove={(id) =>
                  ws.setItemDependencyIds((current) => current.filter((other) => other !== id))
                }
                placeholder={t('tasks:taskDependencies.addTaskWaits')}
                emptyText={
                  ws.workItems.length === 0
                    ? t('tasks:taskDependencies.addAnotherTaskSet')
                    : t('tasks:taskDependencies.noMatchingTasks')
                }
              />
              {typeFields.length > 0 && (
                <fieldset className="create-task__fields">
                  <legend>{t('tasks:customFields.fields')}</legend>
                  {typeFields.map((field) => (
                    <CustomFieldInput
                      key={field.id}
                      field={field}
                      value={ws.itemFieldValues[field.id] ?? undefined}
                      onChange={(value) =>
                        ws.setItemFieldValues((current) => ({ ...current, [field.id]: value }))
                      }
                    />
                  ))}
                </fieldset>
              )}
            </MoreDetails>
            {features.agents && (
              <Checkbox
                label={t('tasks:createRecordModal.handSameAgent')}
                hint={t('tasks:createRecordModal.onceQueuedAgentFinishes')}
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
