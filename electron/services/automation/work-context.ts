import { Refusal } from '@shared/refusal'
import { respondJson } from '../loopback-http'
import { planningChanged, planningOf } from './common'
import type { AutomationRouteDef, RouteCall } from './route-table'

/** The planning service, after checking `:workItemId` is a task of this project. */
function ownTask(call: RouteCall) {
  const planning = planningOf(call.server)
  const task = planning.getWorkItem(call.params.workItemId!)
  if (task.projectId !== call.project.id)
    throw new Refusal('Planning work item belongs to another project')
  return { planning, task }
}

/**
 * Who is working on which task (this device only), so agents working side by
 * side can see each other: a claim names the agent, its checkout and anything
 * it uses that another could clash on, such as a game window or a dev server.
 */
export const WORK_CONTEXT_ROUTES: AutomationRouteDef[] = [
  {
    method: 'GET',
    path: '/working-on',
    description:
      "Every live claim in this project: who says they are working on which task, in which checkout, and what they use. Read it before starting work that uses something shared (a running game, a dev server, a database), so two agents don't use one without knowing. A claim lapses 8 hours after it was last sent.",
    response:
      '{ ok: true, value: Array<{ workItemId, key, title, agent, checkout, uses, since }> }, newest first',
    handler: (call) => {
      const planning = planningOf(call.server)
      const value = planning.workContext.claims(call.project.id).flatMap((claim) => {
        try {
          const task = planning.getWorkItem(claim.workItemId)
          return [{ ...claim, key: task.key ?? null, title: task.title }]
        } catch {
          return []
        }
      })
      respondJson(call.res, 200, { ok: true, value })
    }
  },
  {
    method: 'POST',
    path: '/work-items/:workItemId/working-on',
    description:
      'Say that you are working on this task now, so other agents and the person can see it: agent names you (such as "claude-code: sim speed"), checkout is the folder or worktree you work in, and uses is anything you use that another agent could clash on, such as "game window" or "dev server :5173". Send it again to renew it or change it; it lapses 8 hours after it was last sent, and ends when the task is Done or with DELETE. overlaps lists the other live claims in this project that share your checkout or what you use: stop and agree who goes first before going on. The task shows the claim as workingOn.',
    request: 'JSON body: { agent: string, checkout?: string, uses?: string }',
    response:
      '{ ok: true, value: { workItem: PlanningWorkItem, overlaps: Array<{ workItemId, key, title, agent, checkout, uses, shares: Array<"checkout" | "uses"> }> } }',
    exampleBody: {
      agent: 'claude-code: sim speed',
      checkout: 'worktrees/decoupled-speeds',
      uses: 'game window'
    },
    handler: (call) => {
      const { planning, task } = ownTask(call)
      const { overlaps } = planning.workContext.claim(task.id, task.projectId, call.body)
      planningChanged(call, 'POST working-on', {
        workItem: planning.getWorkItem(task.id),
        overlaps: overlaps.map((overlap) => {
          const other = planning.getWorkItem(overlap.workItemId)
          return { ...overlap, key: other.key ?? null, title: other.title }
        })
      })
    }
  },
  {
    method: 'DELETE',
    path: '/work-items/:workItemId/working-on',
    description:
      "End the claim on this task when you stop working on it, finished or not. Leave a note of where you got to with POST /work-items/:workItemId/comments, not in the task's description.",
    request: 'No body.',
    response: '{ ok: true, value: PlanningWorkItem }',
    handler: (call) => {
      const { planning, task } = ownTask(call)
      planning.workContext.release(task.id)
      planningChanged(call, 'DELETE working-on', planning.getWorkItem(task.id))
    }
  }
]
