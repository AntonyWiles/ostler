import { test } from '@playwright/test'
import * as path from 'path'
import type { NexusAPI } from '../../src/shared/nexus-api'
import { closeAudit, createSampleProject, launchForAudit, openPath } from './a11y-app'

/**
 * The README's screenshots (P10.2): the sample project in a throwaway data
 * folder, light theme, 1440×900, into docs/images/. A screenshot tool, not a
 * test: `npm run docs:screenshots` runs it, and the default run ignores it.
 * Every picture shows sample data only; check each one before committing.
 */

const OUT = path.resolve(__dirname, '../../docs/images')

test('README screenshots', async () => {
  test.setTimeout(120_000)
  const target = await launchForAudit({ theme: 'light', viewport: { width: 1440, height: 900 } })
  try {
    const { page } = target
    const { projectId, taskId } = await createSampleProject(page)
    // Me is named after the Windows account; the pictures show an invented name.
    await page.evaluate(async () => {
      const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
      const people = await api.getPeople()
      const me = people.ok ? people.value.find((person) => person.isMe) : undefined
      if (me) await api.updatePerson(me.id, { name: 'Alex' })
    })
    const shots: Array<[string, string]> = [
      ['board', `/projects/${projectId}/board`],
      ['overview', `/projects/${projectId}/overview`],
      ['list', `/projects/${projectId}/list`],
      ['timeline', `/projects/${projectId}/timeline`],
      ['home', '/home'],
      ['task', `/projects/${projectId}/tasks/${taskId}`]
    ]
    for (const [name, route] of shots) {
      await openPath(page, route)
      await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(OUT, `${name}.png`) })
    }
  } finally {
    await closeAudit(target)
  }
})
