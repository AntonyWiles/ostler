import { test } from '@playwright/test'
import * as path from 'path'
import type { OstlerAPI } from '../../src/shared/ostler-api'
import { closeAudit, createSampleProject, launchForAudit, openPath } from './a11y-app'

/**
 * The README's screenshots (P10.2): the sample project in a throwaway data
 * folder, light theme, 1440×900, into docs/images/, and the user guide's
 * pictures of the same screens into docs/user-guide/images/. A screenshot tool, not a
 * test: `npm run docs:screenshots` runs it, and the default run ignores it.
 * Every picture shows sample data only; check each one before committing.
 */

const OUT = path.resolve(__dirname, '../../docs/images')
const GUIDE_OUT = path.resolve(__dirname, '../../docs/user-guide/images')

test('README screenshots', async () => {
  test.setTimeout(120_000)
  const target = await launchForAudit({ theme: 'light', viewport: { width: 1440, height: 900 } })
  try {
    const { page } = target
    const { projectId, taskId } = await createSampleProject(page)
    // Me is named after the Windows account; the pictures show an invented name.
    await page.evaluate(async (projectId) => {
      const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
      const people = await api.getPeople()
      const me = people.ok ? people.value.find((person) => person.isMe) : undefined
      if (me) await api.updatePerson(me.id, { name: 'Alex' })
      // My work's picture needs tasks assigned to Alex: the dated party tasks and the recurring one.
      const items = await api.getPlanningWorkItems(projectId)
      if (me && items.ok)
        for (const item of items.value.filter((entry) => entry.targetDate))
          await api.updatePlanningWorkItem(item.id, { assigneeId: me.id })
    }, projectId)
    const shots: Array<[string, string, string?]> = [
      ['board', `/projects/${projectId}/board`, 'board'],
      ['overview', `/projects/${projectId}/overview`],
      ['list', `/projects/${projectId}/list`],
      ['timeline', `/projects/${projectId}/timeline`],
      ['home', '/home', 'home-checklist'],
      ['my-work', '/my-work'],
      ['task', `/projects/${projectId}/tasks/${taskId}`],
      ['', '/help/getting-started', 'guide']
    ]
    for (const [name, route, guideName] of shots) {
      await openPath(page, route)
      await page.waitForTimeout(600)
      if (name) await page.screenshot({ path: path.join(OUT, `${name}.png`) })
      if (guideName) await page.screenshot({ path: path.join(GUIDE_OUT, `${guideName}.png`) })
    }
  } finally {
    await closeAudit(target)
  }
})
