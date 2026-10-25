import { chromium, test } from '@playwright/test'
import * as path from 'path'
import { pathToFileURL } from 'url'
import { ADVANCED_DEMO_TEMPLATE_ID, type OstlerAPI } from '../../src/shared/ostler-api'
import { BRAND } from '../../src/shared/brand'
import { closeAudit, createSampleProject, launchForAudit, openPath } from './a11y-app'

/**
 * The README's and the user guide's screenshots (P10.2), 1440×900, on a
 * throwaway data folder. A screenshot tool, not a test: `npm run
 * docs:screenshots` runs it, and the default run ignores it.
 *
 * - docs/images/<view>-light.png and -dark.png: the advanced demo, which has a
 *   full plan. The README shows the one that matches the reader's GitHub theme.
 * - docs/images/social-preview.png: the repository's social preview, from
 *   social-preview.html.
 * - docs/user-guide/images/: the sample project, light theme, which is what a
 *   new person opens first.
 *
 * Every picture shows demo data only; check each one before committing.
 */

const OUT = path.resolve(__dirname, '../../docs/images')
const GUIDE_OUT = path.resolve(__dirname, '../../docs/user-guide/images')

test('User guide screenshots', async () => {
  test.setTimeout(120_000)
  const target = await launchForAudit({ theme: 'light', viewport: { width: 1440, height: 900 } })
  try {
    const { page } = target
    const { projectId } = await createSampleProject(page)
    // Me is named after the Windows account; the pictures show an invented name.
    await page.evaluate(async () => {
      const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
      const people = await api.getPeople()
      const me = people.ok ? people.value.find((person) => person.isMe) : undefined
      if (me) await api.updatePerson(me.id, { name: 'Alex' })
    })
    const shots: Array<[string, string]> = [
      ['board', `/projects/${projectId}/board`],
      ['home-checklist', '/home'],
      ['guide', '/help/getting-started']
    ]
    for (const [name, route] of shots) {
      await openPath(page, route)
      await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(GUIDE_OUT, `${name}.png`) })
    }
  } finally {
    await closeAudit(target)
  }
})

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
        await page.screenshot({ path: path.join(OUT, `${name}-${theme}.png`) })
      }
    } finally {
      await closeAudit(target)
    }
  })
}

// After the dark screenshots, which it shows. Edge is on every Windows PC, so this needs no
// Playwright browser download.
test('Social preview', async () => {
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 640 } })
    await page.goto(pathToFileURL(path.join(__dirname, 'social-preview.html')).href)
    await page.waitForLoadState('load')
    await page.screenshot({ path: path.join(OUT, 'social-preview.png') })
  } finally {
    await browser.close()
  }
})
