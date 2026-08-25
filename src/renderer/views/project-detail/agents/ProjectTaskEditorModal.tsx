import React from 'react'
import {
  PlanningMilestone,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'
import { PROJECT_TASK_STATUSES } from '../types'

interface ProjectTaskEditorModalProps {
  selectedPlanningTask: PlanningWorkItem
  planningTaskBusy: boolean
  planningTaskEditTitle: string
  setPlanningTaskEditTitle: (val: string) => void
  planningTaskEditDescription: string
  setPlanningTaskEditDescription: (val: string) => void
  planningTaskEditStatus: PlanningWorkItemStatus
  setPlanningTaskEditStatus: (val: PlanningWorkItemStatus) => void
  planningTaskEditPriority: PlanningPriority
  setPlanningTaskEditPriority: (val: PlanningPriority) => void
  planningTaskEditMilestoneId: string
  setPlanningTaskEditMilestoneId: (val: string) => void
  planningTaskEditCriteria: string
  setPlanningTaskEditCriteria: (val: string) => void
  planningTaskEditAutoQueue: boolean
  setPlanningTaskEditAutoQueue: (val: boolean) => void
  planningMilestones: PlanningMilestone[]
  onClose: () => void
  onSave: () => void
}

export function ProjectTaskEditorModal({
  selectedPlanningTask,
  planningTaskBusy,
  planningTaskEditTitle,
  setPlanningTaskEditTitle,
  planningTaskEditDescription,
  setPlanningTaskEditDescription,
  planningTaskEditStatus,
  setPlanningTaskEditStatus,
  planningTaskEditPriority,
  setPlanningTaskEditPriority,
  planningTaskEditMilestoneId,
  setPlanningTaskEditMilestoneId,
  planningTaskEditCriteria,
  setPlanningTaskEditCriteria,
  planningTaskEditAutoQueue,
  setPlanningTaskEditAutoQueue,
  planningMilestones,
  onClose,
  onSave
}: ProjectTaskEditorModalProps) {
  return (
    <div className="nexus-project-task-editor-backdrop" role="presentation">
      <section
        className="nexus-project-task-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-task-editor-title"
      >
        <header>
          <div>
            <span className="nexus-project-task-kicker">PROJECT TASK</span>
            <h2 id="project-task-editor-title">Edit task</h2>
          </div>
          <button
            type="button"
            aria-label="Close project task editor"
            disabled={planningTaskBusy}
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="nexus-project-task-editor-form">
          <label>
            Title
            <input
              value={planningTaskEditTitle}
              onChange={(event) => setPlanningTaskEditTitle(event.target.value)}
            />
          </label>
          <label>
            Description
            <textarea
              rows={5}
              value={planningTaskEditDescription}
              onChange={(event) => setPlanningTaskEditDescription(event.target.value)}
            />
          </label>
          <div>
            <label>
              Status
              <select
                value={planningTaskEditStatus}
                disabled={selectedPlanningTask.linkedHarnessTaskId !== null}
                onChange={(event) =>
                  setPlanningTaskEditStatus(event.target.value as PlanningWorkItemStatus)
                }
              >
                {PROJECT_TASK_STATUSES.map((status) => (
                  <option key={status.value} value={status.value}>
                    {status.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Priority
              <select
                value={planningTaskEditPriority}
                onChange={(event) =>
                  setPlanningTaskEditPriority(event.target.value as PlanningPriority)
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
          </div>
          <label>
            Milestone
            <select
              value={planningTaskEditMilestoneId}
              onChange={(event) => setPlanningTaskEditMilestoneId(event.target.value)}
            >
              <option value="">No milestone</option>
              {planningMilestones.map((milestone) => (
                <option key={milestone.id} value={milestone.id}>
                  {milestone.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Acceptance criteria
            <textarea
              rows={5}
              value={planningTaskEditCriteria}
              onChange={(event) => setPlanningTaskEditCriteria(event.target.value)}
              placeholder="One observable condition per line"
            />
          </label>
          <label className="nexus-auto-queue-toggle">
            <input
              type="checkbox"
              checked={planningTaskEditAutoQueue}
              disabled={selectedPlanningTask.linkedHarnessTaskId !== null}
              onChange={(event) => setPlanningTaskEditAutoQueue(event.target.checked)}
            />
            <span>
              <strong>Auto-continue queue</strong>
              <small>
                When queued, the same agent may receive this next after reporting its current task
                finished.
              </small>
            </span>
          </label>
        </div>
        <footer>
          <button type="button" disabled={planningTaskBusy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="nexus-project-detail-btn-primary"
            disabled={planningTaskBusy || !planningTaskEditTitle.trim()}
            onClick={onSave}
          >
            {planningTaskBusy ? 'Saving…' : 'Save changes'}
          </button>
        </footer>
      </section>
    </div>
  )
}
