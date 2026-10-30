import { chromium, test } from '@playwright/test'
import * as os from 'os'
import * as path from 'path'
import { pathToFileURL } from 'url'
import { ADVANCED_DEMO_TEMPLATE_ID, type OstlerAPI } from '../../src/shared/ostler-api'
import { BRAND } from '../../src/shared/brand'
import { closeAudit, launchForAudit, openPath } from '../../tests/e2e/a11y-app'

/**
 * The README's screenshots, 1440×900, on a throwaway data folder. A
 * screenshot tool, not a test, kept out of the public repository; see
 * playwright.config.ts beside it for how to run it.
 *
 * - docs/images/<view>-light.png and -dark.png: the advanced demo, which has a
 *   full plan. The README shows the one that matches the reader's GitHub theme.
 * - docs/images/<view>-full-light.png and -full-dark.png: the whole window the
 *   crop comes from, which the README shows first.
 * - docs/images/social-preview.png: the repository's social preview, from
 *   social-preview.html.
 *
 * Every picture shows demo data only; check each one before committing.
 */

const OUT = path.resolve(__dirname, '../../docs/images')
/** The whole dark Board, for the social preview, which shows more of it than the README does. */
const FULL_BOARD = path.join(os.tmpdir(), 'ostler-board-dark-full.png')

/**
 * The part of each 1440×900 view the README shows, zoomed in: no sidebar, no empty space. Read
 * at the README's width, a whole window is too small to make out.
 */
const CROPS: Record<string, { x: number; y: number; width: number; height: number }> = {
  board: { x: 250, y: 44, width: 930, height: 556 },
  list: { x: 256, y: 215, width: 804, height: 485 },
  timeline: { x: 256, y: 220, width: 854, height: 480 },
  calendar: { x: 385, y: 220, width: 1031, height: 640 },
  overview: { x: 250, y: 255, width: 810, height: 495 },
  task: { x: 560, y: 40, width: 880, height: 620 },
  home: { x: 256, y: 230, width: 1160, height: 482 },
  'my-work': { x: 256, y: 40, width: 804, height: 560 }
}

for (const theme of ['light', 'dark'] as const) {
  test(`README screenshots, ${theme}`, async () => {
    test.setTimeout(180_000)
    // No tips over the screens and no getting-started checklist: a set-up Ostler, not a new one.
    const target = await launchForAudit({
      theme,
      viewport: { width: 1440, height: 900 },
      ui: {
        tips: { enabled: false, dismissed: [] },
        gettingStarted: { dismissed: true, triedView: true, usedSearch: true, sawBackups: true }
      }
    })
    try {
      const { page } = target
      // Made the way "Open the advanced demo" makes it, under the demo's own name.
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
          const people = await api.getPeople()
          const me = people.ok ? people.value.find((person) => person.isMe) : undefined
          if (me) await api.updatePerson(me.id, { name: 'Alex' })
          // Home and My work show what is assigned to Alex: give Alex the open tasks with dates.
          const dated = await api.getPlanningWorkItems(projectId)
          if (me && dated.ok)
            for (const item of dated.value.filter(
              (entry) => entry.targetDate && entry.status !== 'done'
            ))
              await api.updatePlanningWorkItem(item.id, { assigneeId: me.id })
          // The task drawer's picture: the task with the most checklist items, so it has detail.
          const items = await api.getPlanningWorkItems(projectId)
          if (!items.ok || items.value.length === 0) throw new Error('The demo has no tasks')
          const task = [...items.value].sort(
            (a, b) => b.acceptanceCriteria.length - a.acceptanceCriteria.length
          )[0]
          return { projectId, taskId: task.id }
        },
        [ADVANCED_DEMO_TEMPLATE_ID, BRAND.advancedDemoProjectName] as const
      )
      const shots: Array<[string, string]> = [
        ['board', `/projects/${projectId}/board`],
        ['list', `/projects/${projectId}/list`],
        ['timeline', `/projects/${projectId}/timeline`],
        ['calendar', `/projects/${projectId}/calendar`],
        ['overview', `/projects/${projectId}/overview`],
        ['task', `/projects/${projectId}/tasks/${taskId}`],
        ['home', '/home'],
        ['my-work', '/my-work']
      ]
      for (const [name, route] of shots) {
        await openPath(page, route)
        await page.waitForTimeout(800)
        await page.screenshot({ path: path.join(OUT, `${name}-full-${theme}.png`) })
        await page.screenshot({ path: path.join(OUT, `${name}-${theme}.png`), clip: CROPS[name] })
        if (name === 'board' && theme === 'dark') await page.screenshot({ path: FULL_BOARD })
      }
    } finally {
      await closeAudit(target)
    }
  })
}

// After the dark screenshots: it shows the whole dark Board. Edge is on every Windows PC, so this needs no
// Playwright browser download.
test('Social preview', async () => {
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 640 } })
    await page.goto(pathToFileURL(path.join(__dirname, 'social-preview.html')).href)
    await page.waitForLoadState('load')
    await page.evaluate(async (src) => {
      const img = document.querySelector<HTMLImageElement>('img.s')
      if (!img) throw new Error('No screenshot in the social preview')
      img.src = src
      await img.decode()
    }, pathToFileURL(FULL_BOARD).href)
    await page.screenshot({ path: path.join(OUT, 'social-preview.png') })
  } finally {
    await browser.close()
  }
})
