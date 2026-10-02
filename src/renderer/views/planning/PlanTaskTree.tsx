import { useState } from 'react'
import type { AIPlanTaskNode, PlanningPriority } from '@shared/nexus-api'
import { agentPlanTaskDescription, doneWhenSection } from '@shared/agent-plan-briefing'
import { ProposedAttachments } from '../../components/ProposedAttachments'

export interface PlanTaskTreeEdit {
  included: boolean
  title: string
  task: string
  priority: PlanningPriority
  /** Proposed attachments the human left ticked; starts as the node's proposal. */
  attachments: string[]
}

export type PlanTaskTreeEdits = Map<string, PlanTaskTreeEdit>

export function flattenPlanTaskNodes(nodes: AIPlanTaskNode[]): AIPlanTaskNode[] {
  return nodes.flatMap((node) => [node, ...flattenPlanTaskNodes(node.subtasks)])
}

export function initialPlanTaskTreeEdits(nodes: AIPlanTaskNode[]): PlanTaskTreeEdits {
  const edits: PlanTaskTreeEdits = new Map()
  for (const node of flattenPlanTaskNodes(nodes)) {
    edits.set(node.code, {
      included: true,
      title: node.title,
      task: node.task,
      priority: node.priority,
      attachments: node.attachments ?? []
    })
  }
  return edits
}

/**
 * A reusable, indented tree renderer for the agent-plan-split node shape
 * (phases as headers, tasks/subtasks nested up to depth 3). Used both by the
 * wizard's review step (checkboxes, inline editing) and, later, anywhere
 * plan-derived work items are already shown.
 */
export function PlanTaskTree({
  projectId,
  phases,
  edits,
  onToggle,
  onEdit,
  disabled
}: {
  /** For naming proposed attachments; without it none are shown. */
  projectId?: string
  phases: { code: string; name: string; tasks: AIPlanTaskNode[] }[]
  edits: PlanTaskTreeEdits
  onToggle: (code: string, included: boolean) => void
  onEdit: (code: string, patch: Partial<PlanTaskTreeEdit>) => void
  disabled?: boolean
}) {
  return (
    <div className="nexus-plan-task-tree">
      {phases.map((phase) => (
        <div key={phase.code} className="nexus-plan-task-tree-phase">
          <header>
            <span className="nexus-plan-task-tree-code">{phase.code}</span>
            <strong>{phase.name}</strong>
          </header>
          <div className="nexus-plan-task-tree-nodes">
            {phase.tasks.map((node) => (
              <PlanTaskTreeNode
                key={node.code}
                projectId={projectId}
                node={node}
                edits={edits}
                onToggle={onToggle}
                onEdit={onEdit}
                disabled={disabled}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function PlanTaskTreeNode({
  projectId,
  node,
  edits,
  onToggle,
  onEdit,
  disabled
}: {
  projectId?: string
  node: AIPlanTaskNode
  edits: PlanTaskTreeEdits
  onToggle: (code: string, included: boolean) => void
  onEdit: (code: string, patch: Partial<PlanTaskTreeEdit>) => void
  disabled?: boolean
}) {
  const [expanded, setExpanded] = useState(true)
  const edit = edits.get(node.code)
  if (!edit) return null
  const hasChildren = node.subtasks.length > 0

  return (
    <div className={`nexus-plan-task-tree-node depth-${node.depth}`}>
      <div className="nexus-plan-task-tree-row">
        {hasChildren ? (
          <button
            type="button"
            className="nexus-plan-task-tree-toggle"
            aria-label={expanded ? `Collapse ${node.code}` : `Expand ${node.code}`}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className="nexus-plan-task-tree-toggle-spacer" />
        )}
        <input
          type="checkbox"
          checked={edit.included}
          disabled={disabled}
          onChange={(event) => onToggle(node.code, event.target.checked)}
          aria-label={`Include ${node.code}`}
        />
        <span className="nexus-plan-task-tree-code">{node.code}</span>
        <input
          className="nexus-plan-task-tree-title"
          value={edit.title}
          disabled={disabled || !edit.included}
          onChange={(event) => onEdit(node.code, { title: event.target.value })}
          aria-label={`${node.code} title`}
        />
        <select
          value={edit.priority}
          disabled={disabled || !edit.included}
          onChange={(event) =>
            onEdit(node.code, { priority: event.target.value as PlanningPriority })
          }
          aria-label={`${node.code} priority`}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        {node.reliesOn.length > 0 && (
          <span className="nexus-plan-task-tree-reliance">
            {node.reliesOn.map((code) => (
              <span key={code} className="nexus-plan-task-tree-chip">
                relies on {code}
              </span>
            ))}
          </span>
        )}
      </div>
      <textarea
        className="nexus-plan-task-tree-task"
        value={edit.task}
        disabled={disabled || !edit.included}
        rows={2}
        onChange={(event) => onEdit(node.code, { task: event.target.value })}
        aria-label={`${node.code} task detail`}
      />
      <details className="nexus-plan-task-tree-briefing">
        <summary>What the agent will read</summary>
        <pre>
          {[
            agentPlanTaskDescription({ ...node, task: edit.task }),
            doneWhenSection(node.acceptanceCriteria)
          ]
            .filter(Boolean)
            .join('\n\n')}
        </pre>
      </details>
      {projectId && (
        <ProposedAttachments
          projectId={projectId}
          proposed={node.attachments}
          selected={edit.attachments}
          disabled={disabled || !edit.included}
          onChange={(ids) => onEdit(node.code, { attachments: ids })}
        />
      )}
      {expanded && hasChildren && (
        <div className="nexus-plan-task-tree-children">
          {node.subtasks.map((child) => (
            <PlanTaskTreeNode
              key={child.code}
              projectId={projectId}
              node={child}
              edits={edits}
              onToggle={onToggle}
              onEdit={onEdit}
              disabled={disabled}
            />
          ))}
        </div>
      )}
    </div>
  )
}
