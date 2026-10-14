// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PlanningRecurrence } from '@shared/nexus-api'
import { TaskRepeatSection } from '@renderer/views/planning/TaskRepeatSection'
import { makeWorkItem } from '../../fixtures/planning-records'
import { installNexusApi } from '../../fixtures/nexus-api'

/** Opens Repeat… for a task with this recurrence, and returns the Repeats picker. */
async function openRepeat(recurrence: PlanningRecurrence | null) {
  const setPlanningRecurrence = vi.fn()
  installNexusApi({
    getPlanningRecurrence: async () => ({ ok: true, value: recurrence }),
    getPlanningReminders: async () => ({ ok: true, value: [] }),
    setPlanningRecurrence
  })
  render(<TaskRepeatSection item={makeWorkItem('a', { title: 'Water the plants' })} />)
  fireEvent.click(await screen.findByRole('button', { name: recurrence ? 'Change…' : 'Repeat…' }))
  return {
    repeats: (await screen.findByLabelText('Repeats')) as HTMLSelectElement,
    setPlanningRecurrence
  }
}

describe('Repeat dialog', () => {
  it('opens on "Does not repeat" for a task that does not repeat, and saves nothing', async () => {
    const { repeats, setPlanningRecurrence } = await openRepeat(null)
    expect(repeats.value).toBe('none')
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(setPlanningRecurrence).not.toHaveBeenCalled()
  })

  it('opens on its own rule for a task that repeats', async () => {
    const { repeats } = await openRepeat({
      workItemId: 'a',
      projectId: 'p1',
      rule: { every: 'month', interval: 1, monthDay: 12 },
      endsOn: null,
      remaining: null
    })
    expect(repeats.value).toBe('monthly')
  })
})
