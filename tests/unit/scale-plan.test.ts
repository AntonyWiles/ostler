import { describe, expect, it } from 'vitest'
import { SCALE, buildScalePlan } from '../../electron/app/dev-seed/scale-plan'

describe('the scale dataset plan (P9.1)', () => {
  const plan = buildScalePlan()

  it('holds what the brief asks for', () => {
    const tasks = plan.projects.flatMap((project) => project.tasks)
    expect(plan.projects).toHaveLength(50)
    expect(plan.projects.filter((project) => project.withFolder)).toHaveLength(5)
    expect(plan.projects[0].tasks).toHaveLength(5_000)
    expect(plan.projects[1].tasks).toHaveLength(500)
    expect(tasks.reduce((sum, task) => sum + task.path.length, 0)).toBe(SCALE.statusChanges)
    expect(plan.comments).toHaveLength(3_000)
    expect(plan.libraryItems).toHaveLength(300)
    expect(plan.savedViews).toHaveLength(40)
    for (const kind of ['labels', 'checklist', 'dependsOn'] as const) {
      expect(tasks.some((task) => task[kind].length > 0)).toBe(true)
    }
    expect(tasks.some((task) => task.parent !== null)).toBe(true)
    expect(tasks.some((task) => task.assignee !== null && task.dueOffset !== null)).toBe(true)
  })

  it('is the same every time, so runs compare', () => {
    expect(buildScalePlan()).toEqual(plan)
  })

  it('links only earlier, top-level tasks, which the services accept', () => {
    for (const project of plan.projects) {
      for (const task of project.tasks) {
        if (task.parent !== null) {
          expect(task.parent).toBeLessThan(task.index)
          expect(project.tasks[task.parent].parent).toBeNull()
          expect(task.dependsOn).toEqual([])
        }
        for (const dependency of task.dependsOn) {
          expect(dependency).toBeLessThan(task.index)
          expect(project.tasks[dependency].parent).toBeNull()
        }
        expect(task.checked).toBeLessThanOrEqual(task.checklist.length)
      }
    }
  })
})
