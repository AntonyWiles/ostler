// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { parentCandidates } from '@renderer/views/planning/MakeSubtaskDialog'
import type { PlanningWorkItem } from '@shared/ostler-api'

const task = (id: string, extra: Partial<PlanningWorkItem> = {}) =>
  ({ id, parentWorkItemId: null, ...extra }) as PlanningWorkItem

describe('Make subtask of', () => {
  it('offers every live task but the task itself, its own subtasks and its current parent', () => {
    const items = [
      task('parent'),
      task('target', { parentWorkItemId: 'parent' }),
      task('child', { parentWorkItemId: 'target' }),
      task('grandchild', { parentWorkItemId: 'child' }),
      task('other'),
      task('archived', { archivedAt: 1 }),
      task('binned', { deletedAt: 1 })
    ]
    expect(parentCandidates(items[1], items).map((item) => item.id)).toEqual(['other'])
  })
})
