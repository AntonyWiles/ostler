import { test } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { ADVANCED_DEMO_TEMPLATE_ID, type OstlerAPI } from '../../src/shared/ostler-api'
import { BRAND } from '../../src/shared/brand'
import { closeAudit, launchForAudit, openPath } from './a11y-app'

// Scratch: tall screenshots of the densest screens, for the readability pass.
const OUT = path.resolve(__dirname, '../../readability-shots', process.env.SHOTS_TAG ?? 'now')

test('readability shots', async () => {
  test.setTimeout(180_000)
  fs.mkdirSync(OUT, { recursive: true })
  const target = await launchForAudit({
    theme: 'light',
    viewport: { width: 1440, height: 2400 },
    ui: {
      tips: { enabled: false, dismissed: [] },
      gettingStarted: { dismissed: true, triedView: true, usedSearch: true, sawBackups: true }
    }
  })
  try {
    const { page } = target
    const { projectId, taskId } = await page.evaluate(
      async ([templateId, name]) => {
        const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
        const created = await api.createProject({
          name,
          color: '',
          tags: [],
          notes: '',
          folder: null,
          templateId
        })
        if (!created.ok) throw new Error(created.error)
        const projectId = created.value.project.id
        const items = await api.getPlanningWorkItems(projectId)
        if (!items.ok) throw new Error('no tasks')
        const open = items.value.filter((entry) => entry.status !== 'done')
        const task = [...open].sort(
          (a, b) => b.acceptanceCriteria.length - a.acceptanceCriteria.length
        )[0]
        // One overdue task, so the Overview's attention state shows.
        const late = open.find((entry) => entry.id !== task.id && !entry.startDate)
        if (late) {
          const moved = await api.updatePlanningWorkItem(late.id, { targetDate: '2026-10-20' })
          if (!moved.ok) throw new Error(moved.error)
        }
        return { projectId, taskId: task.id }
      },
      [ADVANCED_DEMO_TEMPLATE_ID, BRAND.advancedDemoProjectName] as const
    )
    const shots: Array<[string, string]> = [
      ['task', `/projects/${projectId}/tasks/${taskId}`],
      ['overview', `/projects/${projectId}/overview`],
      ['home', '/home'],
      ['my-work', '/my-work']
    ]
    // The task drawer at its narrowest, default and wider widths, tall enough to see it all.
    await page.setViewportSize({ width: 1920, height: 2400 })
    for (const drawer of [320, 480, 720, 1000]) {
      await page.evaluate(
        (w) => window.localStorage.setItem('ostler.drawer-width.task', String(w)),
        drawer
      )
      await openPath(page, '/home')
      await openPath(page, shots[0][1])
      await page.waitForTimeout(900)
      await page.screenshot({
        path: path.join(OUT, `drawer-${drawer}.png`),
        clip: { x: 1920 - drawer - 8, y: 0, width: drawer + 8, height: 2400 }
      })
    }
    await page.setViewportSize({ width: 1366, height: 3200 })
    await openPath(page, shots[1][1])
    await page.waitForTimeout(900)
    await page.screenshot({ path: path.join(OUT, 'overview-tall.png') })
    // Small laptop, typical laptop, full HD, large monitor.
    const sizes: Array<[number, number]> = [
      [1024, 700],
      [1366, 768],
      [1920, 1080],
      [2560, 1440]
    ]
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      for (const [name, route] of shots) {
        await openPath(page, route)
        await page.waitForTimeout(900)
        await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`) })
      }
    }
  } finally {
    await closeAudit(target)
  }
})
