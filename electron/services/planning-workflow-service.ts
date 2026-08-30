import { v4 as uuidv4 } from 'uuid'
import type { AIPlanTaskNode, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import type { PlanningService } from './planning-service'

/** Multi-record planning workflows layered over the planning persistence service. */
export class PlanningWorkflowService {
  constructor(private readonly planning: PlanningService) {}

  isWorkItemEligibleForDispatch(projectId: string, workItemId: string): boolean {
    try {
      const item = this.planning.getWorkItem(workItemId)
      if (item.projectId !== projectId) return false
      if (item.status !== 'ready' && item.status !== 'active') return false
      const items = new Map(
        this.planning.listWorkItems(projectId).map((candidate) => [candidate.id, candidate])
      )
      if (item.dependencyIds.some((dependencyId) => items.get(dependencyId)?.status !== 'done')) {
        return false
      }
      if (
        this.planning
          .listBlockersForWorkItem(workItemId)
          .some((blocker) => blocker.status === 'open')
      ) {
        return false
      }
      return ![...items.values()].some((candidate) => candidate.parentWorkItemId === workItemId)
    } catch {
      return false
    }
  }

  prepareHarnessHandoff(projectId: string, workItemId: string): PlanningWorkItem {
    const item = this.planning.getWorkItem(workItemId)
    if (item.projectId !== projectId)
      throw new Error('Planning work item belongs to another project')
    if (item.linkedHarnessTaskId) return item
    if (item.status !== 'ready') throw new Error('Only Ready work can be queued for an agent')
    const items = new Map(
      this.planning.listWorkItems(projectId).map((candidate) => [candidate.id, candidate])
    )
    if (item.dependencyIds.some((dependencyId) => items.get(dependencyId)?.status !== 'done')) {
      throw new Error('Complete all dependencies before queuing this work for an agent')
    }
    return this.planning.compareAndSetHarnessTaskId(item.id, null, uuidv4())
  }

  clearHarnessHandoff(
    projectId: string,
    workItemId: string,
    harnessTaskId: string
  ): PlanningWorkItem {
    const item = this.planning.getWorkItem(workItemId)
    if (item.projectId !== projectId)
      throw new Error('Planning work item belongs to another project')
    if (item.linkedHarnessTaskId !== harnessTaskId) {
      throw new Error('Planning work item is not linked to this harness task')
    }
    return this.planning.compareAndSetHarnessTaskId(item.id, harnessTaskId, null)
  }

  createAgentPlanTasks(
    projectId: string,
    milestoneId: string | null,
    phases: { code: string; name: string; tasks: AIPlanTaskNode[] }[],
    idempotencyKey: string
  ): PlanningWorkItem[] {
    if (!Array.isArray(phases) || phases.length === 0 || phases.length > 8) {
      throw new Error('An agent plan must contain between one and eight phases')
    }
    const key = this.requiredText(idempotencyKey, 'Idempotency key', 200)
    const existing = this.planning
      .listWorkItems(projectId)
      .filter((item) => item.labels.includes(key))
    if (existing.length > 0) return existing

    type FlatNode = { node: AIPlanTaskNode; phaseCode: string; phaseName: string }
    const flat: FlatNode[] = []
    const flatten = (node: AIPlanTaskNode, phaseCode: string, phaseName: string): void => {
      flat.push({ node, phaseCode, phaseName })
      for (const child of node.subtasks.slice(0, 5)) flatten(child, phaseCode, phaseName)
    }
    for (const phase of phases) {
      if (phase.tasks.length > 12) {
        throw new Error(`Phase ${phase.code} has more than twelve top-level tasks`)
      }
      for (const task of phase.tasks) flatten(task, phase.code, phase.name)
    }
    if (flat.length === 0) throw new Error('No tasks were selected for this plan')
    if (flat.length > 60) throw new Error('An agent plan may not exceed sixty total nodes')

    const codeToNode = new Map(flat.map((entry) => [entry.node.code, entry.node]))
    const parentCodeOf = (code: string): string | null => {
      const lastDot = code.lastIndexOf('.')
      return lastDot === -1 ? null : code.slice(0, lastDot)
    }

    return this.planning.runInTransaction(() => {
      const codeToId = new Map<string, string>()
      const created: PlanningWorkItem[] = []
      for (const { node, phaseCode, phaseName } of flat) {
        const item = this.planning.createWorkItem(
          projectId,
          {
            title: node.title,
            description: [node.context, node.task].filter(Boolean).join('\n\n'),
            milestoneId,
            status: 'backlog',
            priority: node.priority,
            labels: ['agent-plan-split', key],
            acceptanceCriteria: node.acceptanceCriteria,
            taskCode: node.code,
            phaseCode,
            phaseName
          },
          'ai-approved'
        )
        codeToId.set(node.code, item.id)
        created.push(item)
      }

      for (const { node } of flat) {
        const id = codeToId.get(node.code)
        if (!id) continue
        const dependencyIds = node.reliesOn
          .filter((code) => codeToNode.has(code))
          .map((code) => codeToId.get(code))
          .filter((value): value is string => Boolean(value))
        const parentCode = parentCodeOf(node.code)
        const parentWorkItemId = parentCode ? (codeToId.get(parentCode) ?? null) : null
        const status: PlanningWorkItemStatus = dependencyIds.length === 0 ? 'ready' : 'backlog'
        this.planning.updateWorkItem(id, { dependencyIds, status })
        if (parentWorkItemId) this.planning.setAgentPlanParent(id, parentWorkItemId)
      }
      return created.map((item) => this.planning.getWorkItem(item.id))
    })
  }

  private requiredText(value: unknown, label: string, maximum: number): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`)
    if (value.trim().length > maximum) throw new Error(`${label} is too long`)
    return value.trim()
  }
}
