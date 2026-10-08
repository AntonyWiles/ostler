// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { usePlanningWorkspace } from '@renderer/hooks/usePlanningWorkspace'
import { installNexusApi } from '../fixtures/nexus-api'
import { makeWorkItem } from '../fixtures/planning-records'

async function workspaceWith(
  items = [makeWorkItem('a', { labels: ['x'], acceptanceCriteria: ['One'] })]
) {
  installNexusApi({
    getPlanningGoals: async () => ({ ok: true, value: [] }),
    getPlanningMilestones: async () => ({ ok: true, value: [] }),
    getPlanningWorkItems: async () => ({ ok: true, value: items }),
    getPlanningDecisions: async () => ({ ok: true, value: [] }),
    getPlanningWipLimits: async () => ({ ok: true, value: {} }),
    getPlanningBoardPresets: async () => ({ ok: true, value: [] }),
    getPlanningLatestStatusChanges: async () => ({ ok: true, value: {} }),
    listOpenBlockers: async () => ({ ok: true, value: [] }),
    getAIProjectBrief: async () => ({ ok: true, value: null }),
    listWorkItemsWithChangedSources: async () => ({ ok: true, value: [] }),
    countWorkItemAttachments: async () => ({ ok: true, value: {} })
  })
  const hook = renderHook(() => usePlanningWorkspace('p1', () => {}))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  act(() => hook.result.current.openWorkItem(items[0]))
  return hook
}

describe('task drawer edits', () => {
  it('is clean when opened and dirty once a field changes', async () => {
    const { result } = await workspaceWith()
    expect(result.current.isDirty).toBe(false)
    act(() => result.current.setEditTitle('Renamed'))
    expect(result.current.isDirty).toBe(true)
    act(() => result.current.setEditTitle(result.current.selectedWorkItem!.title))
    expect(result.current.isDirty).toBe(false)
  })

  it('ignores blank checklist rows and padding, as the save does', async () => {
    const { result } = await workspaceWith()
    act(() => result.current.setEditCriteria(['One ', '']))
    expect(result.current.isDirty).toBe(false)
    act(() => result.current.setEditCriteria(['One', 'Two']))
    expect(result.current.isDirty).toBe(true)
  })

  it('counts a change of labels or dependencies', async () => {
    const { result } = await workspaceWith()
    act(() => result.current.setEditLabels(['x', 'y']))
    expect(result.current.isDirty).toBe(true)
    act(() => result.current.setEditLabels(['x']))
    act(() => result.current.setEditDependencyIds(['b']))
    expect(result.current.isDirty).toBe(true)
  })
})
