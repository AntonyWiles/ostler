import { useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { ESTIMATE_UNIT_SHORT, TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { MAX_ESTIMATE } from '@shared/nexus-api'
import { compareIsoDates } from '@shared/dates'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  Button,
  DateField,
  Drawer,
  InlineAlert,
  Menu,
  NumberField,
  PriorityIcon,
  STATUS_ICONS,
  SegmentedControl,
  Select,
  TextArea,
  TextField,
  useConfirm
} from '../../ui'
import { Archive, Icon, Plus, Sparkles, Trash2 } from '../../ui/icons'
import { ProposedAttachments } from '../../components/ProposedAttachments'
import { useFeatures } from '../../navigation/features'
import { WorkItemSourcesSection } from './WorkItemSourcesSection'
import { WorkItemAttachmentsSection } from './WorkItemAttachmentsSection'
import { TaskDrawerSection } from './TaskDrawerSection'
import { TaskChecklistEditor } from './TaskChecklistEditor'
import { TaskDependencies } from './TaskDependencies'
import { TaskLabelsField } from './TaskLabelsField'
import { AssigneeField } from './AssigneeField'
import { useProjectEstimateUnit } from '../../context/NexusContext'
import { TaskSubtasksSection, phaseLabel, subtaskPhasesOf } from './TaskSubtasksSection'
import { TaskAgentRunSection } from './TaskAgentRunSection'
import { TaskVerificationSection } from './TaskVerificationSection'
import { TaskActivitySection } from './TaskActivitySection'
import { TaskRepeatSection } from './TaskRepeatSection'
import './WorkItemDrawer.css'
import { t } from '@shared/i18n'
import { formatDate } from '@shared/format'

const PRIORITY_OPTIONS = TASK_PRIORITIES.map((priority) => ({
  value: priority,
  get label() {
    return taskPriorityLabel(priority)
  }
}))

const stampDate = (at: number) =>
  formatDate(new Date(at), { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * The task drawer (design-system.md, "Drawers"): the task as a document you
 * can edit. The header holds its status and title, the fields grid the short
 * facts, the body the description, checklist, subtasks, dependencies and
 * Library links, and, while agents are on, the agent run and verification.
 *
 * Edits apply on Save, never as you type: an applied AI re-draft holds its
 * Library changes until then (Library phase 7). Closing with unsaved edits
 * asks first.
 */
export function WorkItemDrawer({ ws }: { ws: PlanningWorkspace }) {
  const item = ws.selectedWorkItem
  const confirm = useConfirm()
  const titleRef = useRef<HTMLTextAreaElement | null>(null)

  /** Leaves the drawer, asking first when that would lose edits; then runs `then`. */
  const requestLeave = async (then?: () => void) => {
    if (ws.isDirty) {
      const ok = await confirm({
        title: t('tasks:workItemDrawer.discardChanges'),
        body: item
          ? t('tasks:workItemDrawer.editsNotSaved', { title: item.title })
          : t('tasks:workItemDrawer.editsToTaskNotSaved'),
        confirmLabel: t('tasks:workItemDrawer.discardChanges2'),
        cancelLabel: t('tasks:workItemDrawer.keepEditing'),
        tone: 'danger'
      })
      if (!ok) return
    }
    ws.closeWorkItem()
    then?.()
  }

  return (
    <Drawer
      id="task"
      open={item !== null}
      onClose={() => void requestLeave()}
      canDismiss
      initialFocusRef={titleRef}
      defaultWidth={560}
      className="task-drawer"
      headerStart={item ? <StatusSelect ws={ws} item={item} /> : null}
      title={
        // A one-line textarea that grows, so a long title wraps instead of
        // scrolling out of sight. Enter saves, as in any field of the form.
        <textarea
          ref={titleRef}
          className="task-drawer__title-input"
          aria-label={t('tasks:workItemDrawer.title')}
          form="task-drawer-form"
          rows={1}
          required
          value={ws.editTitle}
          onChange={(event) => ws.setEditTitle(event.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            const form = document.getElementById('task-drawer-form')
            if (form instanceof HTMLFormElement) form.requestSubmit()
          }}
        />
      }
      actions={item ? <TaskMoreMenu ws={ws} item={item} /> : null}
      footer={
        item ? <DrawerFooter ws={ws} item={item} onCancel={() => void requestLeave()} /> : null
      }
    >
      {item && (
        <form
          id="task-drawer-form"
          className="task-drawer__form"
          onSubmit={(event) => void ws.saveWorkItem(event)}
        >
          <DrawerBody ws={ws} item={item} requestLeave={requestLeave} />
        </form>
      )}
    </Drawer>
  )
}

/** The status, as a Select that reads like a StatusBadge. A queued task moves through the queue. */
function StatusSelect({ ws, item }: { ws: PlanningWorkspace; item: PlanningWorkItem }) {
  const linked = item.linkedHarnessTaskId !== null
  return (
    <div className={`task-drawer__status ui-status-badge--${ws.editStatus}`}>
      <Icon icon={STATUS_ICONS[ws.editStatus]} className="task-drawer__status-icon" />
      <Select
        label={t('tasks:workItemDrawer.status')}
        hideLabel
        size="sm"
        value={ws.editStatus}
        disabled={linked}
        title={linked ? t('tasks:workItemDrawer.queuedAgentStatusFollows') : undefined}
        onChange={(event) => ws.setEditStatus(event.target.value as PlanningWorkItemStatus)}
        options={COLUMNS.map((column) => ({ value: column.status, label: column.label }))}
      />
    </div>
  )
}

function TaskMoreMenu({ ws, item }: { ws: PlanningWorkspace; item: PlanningWorkItem }) {
  const blocker = ws.deletionBlocker(item)
  return (
    <Menu
      label={t('tasks:workItemDrawer.taskActions')}
      placement="bottom-end"
      items={[
        {
          label: t('tasks:workItemDrawer.archive'),
          icon: Archive,
          disabled: ws.busy || blocker !== null,
          hint:
            blocker?.replace('deleted', 'archived') ??
            t('tasks:workItemDrawer.moveTaskProjectArchive'),
          onSelect: () => void ws.archiveWorkItem(item)
        },
        {
          label: t('tasks:workItemDrawer.moveRecycleBin'),
          icon: Trash2,
          tone: 'danger',
          disabled: ws.busy || blocker !== null,
          hint: blocker ?? t('tasks:workItemDrawer.restorable30Days'),
          onSelect: () => void ws.deleteWorkItem(item)
        }
      ]}
    />
  )
}

function DrawerFooter({
  ws,
  item,
  onCancel
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
  onCancel: () => void
}) {
  return (
    <div className="task-drawer__footer">
      <div className="task-drawer__stamps">
        <span>
          {item.updatedAt && item.updatedAt !== item.createdAt
            ? t('tasks:workItemDrawer.createdUpdated', {
                created: stampDate(item.createdAt),
                updated: stampDate(item.updatedAt)
              })
            : t('tasks:workItemDrawer.created', { date: stampDate(item.createdAt) })}
        </span>
        {ws.pendingLibraryChanges?.workItemId === item.id && (
          <span>{t('tasks:workItemDrawer.reLinkedSourcesAttachments')}</span>
        )}
      </div>
      <div className="task-drawer__footer-actions">
        <Button variant="secondary" onClick={onCancel}>
          {t('tasks:workItemDrawer.cancel')}
        </Button>
        <Button
          variant="primary"
          type="submit"
          form="task-drawer-form"
          loading={ws.busy}
          disabled={ws.busy}
        >
          {ws.busy ? t('tasks:workItemDrawer.saving') : t('tasks:workItemDrawer.saveChanges')}
        </Button>
      </div>
    </div>
  )
}

function DrawerBody({
  ws,
  item,
  requestLeave
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
  requestLeave: (then?: () => void) => Promise<void>
}) {
  // Agent and AI controls appear only while their feature is on (D10, D11).
  const features = useFeatures()
  const estimateUnit = useProjectEstimateUnit(item.projectId)
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  const knownLabels = useMemo(
    () => [...new Set(ws.workItems.flatMap((candidate) => candidate.labels))].sort(),
    [ws.workItems]
  )
  const openTask = (target: PlanningWorkItem) => void requestLeave(() => ws.openWorkItem(target))
  const linkedDecisions = ws.decisions.filter((decision) =>
    decision.linkedWorkItemIds.includes(item.id)
  )

  return (
    <>
      {ws.error && <InlineAlert tone="danger">{ws.error}</InlineAlert>}
      <ImprovementDraft ws={ws} item={item} />

      <div className="task-drawer__fields">
        <AssigneeField
          className="task-drawer__field-wide"
          value={ws.editAssigneeId}
          onChange={ws.setEditAssigneeId}
        />
        <Select
          label={t('tasks:workItemDrawer.priority')}
          size="sm"
          value={ws.editPriority}
          onChange={(event) => ws.setEditPriority(event.target.value as PlanningPriority)}
          options={PRIORITY_OPTIONS}
        />
        <Select
          label={t('tasks:workItemDrawer.milestone')}
          size="sm"
          value={ws.editMilestoneId}
          onChange={(event) => ws.setEditMilestoneId(event.target.value)}
          options={[
            { value: '', label: t('tasks:workItemDrawer.noMilestone') },
            ...ws.milestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
          ]}
        />
        <DateField
          label={t('tasks:workItemDrawer.startDate')}
          value={ws.editStartDate}
          onChange={ws.setEditStartDate}
          due={false}
        />
        <DateField
          label={t('tasks:workItemDrawer.dueDate')}
          value={ws.editTargetDate}
          onChange={ws.setEditTargetDate}
          due={ws.editStatus !== 'done'}
          error={
            ws.editStartDate &&
            ws.editTargetDate &&
            compareIsoDates(ws.editStartDate, ws.editTargetDate) > 0
              ? t('tasks:workItemDrawer.startDateAfterDue')
              : undefined
          }
        />
        <NumberField
          label={t('tasks:workItemDrawer.estimate')}
          min={0}
          max={MAX_ESTIMATE}
          step={estimateUnit === 'hours' ? 0.5 : 1}
          unit={ESTIMATE_UNIT_SHORT[estimateUnit]}
          placeholder={t('tasks:workItemDrawer.none')}
          hint={
            estimateUnit === 'hours'
              ? t('tasks:workItemDrawer.hours')
              : t('tasks:workItemDrawer.points')
          }
          value={ws.editEstimate}
          onChange={ws.setEditEstimate}
        />
        <div className="task-drawer__field-wide">
          <TaskLabelsField
            labels={ws.editLabels}
            known={knownLabels}
            onChange={ws.setEditLabels}
            colorOf={ws.labelColor}
          />
        </div>
        {item.parentWorkItemId && <PhaseFields ws={ws} item={item} />}
      </div>

      <TaskDrawerSection
        title={t('tasks:workItemDrawer.description')}
        actions={
          <>
            {features.ai && (
              <Button
                size="sm"
                variant="ai"
                icon={Sparkles}
                loading={ws.aiImproveBusy}
                title={t('tasks:workItemDrawer.draftClearerScopeChecklist')}
                onClick={() => void ws.improveWorkItem()}
              >
                {ws.aiImproveBusy
                  ? t('tasks:workItemDrawer.improving')
                  : t('tasks:workItemDrawer.improveScope')}
              </Button>
            )}
            <SegmentedControl
              label={t('tasks:workItemDrawer.descriptionView')}
              size="sm"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'write', label: t('tasks:workItemDrawer.write') },
                { value: 'preview', label: t('tasks:workItemDrawer.preview') }
              ]}
            />
          </>
        }
      >
        {mode === 'write' ? (
          <TextArea
            label={t('tasks:workItemDrawer.description')}
            hideLabel
            autoGrow
            maxRows={20}
            rows={4}
            placeholder={t('tasks:workItemDrawer.whatTaskWhatDone')}
            value={ws.editDescription}
            onChange={(event) => ws.setEditDescription(event.target.value)}
          />
        ) : (
          <div className="task-drawer__markdown">
            {ws.editDescription.trim() ? (
              <Markdown rehypePlugins={[rehypeSanitize]}>{ws.editDescription}</Markdown>
            ) : (
              <p className="task-drawer__muted">{t('tasks:workItemDrawer.noDescriptionYet')}</p>
            )}
          </div>
        )}
      </TaskDrawerSection>

      <TaskDrawerSection title={t('tasks:workItemDrawer.checklist')}>
        <TaskChecklistEditor
          items={ws.editCriteria}
          onChange={ws.setEditCriteria}
          saved={item.acceptanceCriteria}
          checked={item.checkedCriteria}
          onCheck={(text, checked) => void ws.setChecklistItemChecked(text, checked)}
        />
      </TaskDrawerSection>

      <TaskSubtasksSection ws={ws} item={item} openTask={openTask} />

      <TaskDrawerSection
        title={t('tasks:workItemDrawer.dependencies')}
        description={
          item.parentWorkItemId
            ? t('tasks:workItemDrawer.tasksPhaseMustDone')
            : t('tasks:workItemDrawer.tasksMustDoneBefore')
        }
      >
        <TaskDependencies ws={ws} item={item} openTask={openTask} />
      </TaskDrawerSection>

      <TaskRepeatSection item={item} />

      <TaskDrawerSection
        title={t('tasks:workItemDrawer.decisions')}
        actions={
          <>
            {features.ai && (
              <Button
                size="sm"
                variant="ai"
                icon={Sparkles}
                disabled={ws.busy}
                onClick={() => void ws.draftAIDecision(item.id)}
              >
                {t('tasks:workItemDrawer.draftAi')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              disabled={ws.busy}
              onClick={() => ws.openDecisionCreate(item.id)}
            >
              {t('tasks:workItemDrawer.record')}
            </Button>
          </>
        }
      >
        {linkedDecisions.length > 0 ? (
          <ul className="task-library-list">
            {linkedDecisions.map((decision) => (
              <li key={decision.id} className="task-library-list__row">
                <button
                  type="button"
                  className="task-library-list__open"
                  title={t('tasks:workItemDrawer.openDecision')}
                  onClick={() =>
                    void requestLeave(() => {
                      ws.setWorkspaceView('decisions')
                      ws.openDecisionEdit(decision)
                    })
                  }
                >
                  <span className="task-library-list__kind">{decision.date}</span>
                  <span className="task-library-list__title">{decision.title}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="task-drawer__muted">{t('tasks:workItemDrawer.noDecisionsLinkedTask')}</p>
        )}
      </TaskDrawerSection>

      <WorkItemSourcesSection ws={ws} workItem={item} requestLeave={requestLeave} />
      {features.agents && <WorkItemAttachmentsSection workItem={item} />}
      {features.agents && <TaskAgentRunSection ws={ws} item={item} />}
      {features.agents && <TaskVerificationSection ws={ws} item={item} />}
      <TaskActivitySection item={item} />
    </>
  )
}

/** A subtask's phase: which one it is in, and the phase's name. */
function PhaseFields({ ws, item }: { ws: PlanningWorkspace; item: PlanningWorkItem }) {
  const parentId = item.parentWorkItemId as string
  const phases = subtaskPhasesOf(ws.workItems, parentId)
  const nextPhaseNumber =
    phases.length > 0 ? Math.max(...phases.map((phase) => phase.number)) + 1 : 1
  const siblingCount = ws.workItems.filter(
    (candidate) =>
      candidate.parentWorkItemId === parentId &&
      candidate.subtaskPhaseNumber === ws.editSubtaskPhaseNumber &&
      candidate.id !== item.id
  ).length
  return (
    <>
      <Select
        label={t('tasks:workItemDrawer.phase')}
        size="sm"
        value={String(ws.editSubtaskPhaseNumber ?? '')}
        onChange={(event) => {
          const number = Number(event.target.value)
          ws.setEditSubtaskPhaseNumber(number)
          const phase = phases.find((candidate) => candidate.number === number)
          ws.setEditSubtaskPhaseName(phase?.name ?? '')
        }}
        options={[
          ...phases.map((phase) => ({
            value: String(phase.number),
            label: phaseLabel(phase)
          })),
          ...(phases.some((phase) => phase.number === ws.editSubtaskPhaseNumber)
            ? []
            : [
                {
                  value: String(nextPhaseNumber),
                  label: t('tasks:workItemDrawer.phaseNew', { nextPhaseNumber })
                }
              ])
        ]}
      />
      <TextField
        label={t('tasks:workItemDrawer.phaseName')}
        value={ws.editSubtaskPhaseName}
        disabled={siblingCount > 0}
        hint={siblingCount > 0 ? t('tasks:workItemDrawer.sharedOtherTasksPhase') : undefined}
        placeholder={t('tasks:workItemDrawer.exampleBackend')}
        onChange={(event) => ws.setEditSubtaskPhaseName(event.target.value)}
      />
    </>
  )
}

/** An AI re-draft of this task, to apply to the editor or dismiss. */
function ImprovementDraft({ ws, item }: { ws: PlanningWorkspace; item: PlanningWorkItem }) {
  const draft = ws.aiWorkItemDraft
  // The draft's proposed attachments the person left ticked, per draft.
  const [picked, setPicked] = useState<{ key: string; ids: string[] } | null>(null)
  if (!draft) return null
  const attachments = picked?.key === draft.generatedAt ? picked.ids : (draft.attachments ?? [])
  return (
    <section
      className="task-drawer__panel task-drawer__draft"
      aria-label={t('tasks:workItemDrawer.aiImprovementDraft')}
    >
      <div className="task-drawer__draft-head">
        <div>
          <p className="task-drawer__muted">{t('tasks:workItemDrawer.reviewBeforeApplying')}</p>
          <h3>{draft.title}</h3>
        </div>
        <PriorityIcon priority={draft.priority} showLabel />
      </div>
      <p className="task-drawer__text">{draft.description}</p>
      {draft.acceptanceCriteria.length > 0 && (
        <ul className="task-drawer__bullets">
          {draft.acceptanceCriteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
      )}
      <p className="task-drawer__muted">{draft.rationale}</p>
      {[...draft.assumptions, ...draft.warnings].map((caveat) => (
        <p key={caveat} className="task-drawer__muted">
          {caveat}
        </p>
      ))}
      <ProposedAttachments
        projectId={item.projectId}
        proposed={draft.attachments}
        selected={attachments}
        onChange={(ids) => setPicked({ key: draft.generatedAt, ids })}
      />
      <div className="task-drawer__row-actions">
        <Button size="sm" variant="ghost" onClick={() => ws.setAiWorkItemDraft(null)}>
          {t('tasks:workItemDrawer.dismiss')}
        </Button>
        {/* Applying holds the ticked attachments (recorded as Nexus AI's) and
            the re-linked sources as pending; saving the task records them. */}
        <Button
          size="sm"
          variant="primary"
          onClick={() => ws.applyWorkItemImprovement(attachments)}
        >
          {t('tasks:workItemDrawer.applyEditor')}
        </Button>
      </div>
    </section>
  )
}
