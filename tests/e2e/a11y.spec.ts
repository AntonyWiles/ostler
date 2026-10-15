import { expect, test, type Page } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import {
  audit,
  closeAudit,
  createSampleProject,
  describeFindings,
  launchForAudit,
  openPath,
  registeredIds,
  startApp,
  type A11yApp,
  type Finding
} from './a11y-app'

/**
 * The accessibility audit (P9.2, docs/accessibility.md): axe-core over every
 * registered view, every settings section, the main dialogs and the welcome,
 * on the sample project, in light, dark and Windows forced colours. A serious
 * or critical WCAG 2.2 A/AA violation fails the run.
 *
 * The views come from the navigation registry, so a new view is audited
 * without touching this file.
 */

/** Light, dark and forced colours, plus Compact, where targets are smallest (WCAG 2.5.8). */
type Mode = 'light' | 'dark' | 'forced' | 'compact'
const MODES: Mode[] = ['light', 'dark', 'forced', 'compact']

let target: A11yApp | null = null

test.afterEach(async () => {
  if (target) await closeAudit(target)
  target = null
})

async function start(mode: Mode, options: { fresh?: boolean; agents?: boolean } = {}) {
  target = await launchForAudit({
    theme: mode === 'dark' ? 'dark' : 'light',
    density: mode === 'compact' ? 'compact' : 'comfortable',
    ...options
  })
  if (mode === 'forced') await target.page.emulateMedia({ forcedColors: 'active' })
  return target.page
}

/** Opens a dialog with `open`, audits it, then closes it with Escape. */
async function auditDialog(
  page: Page,
  name: string | RegExp,
  where: string,
  open: () => Promise<void>,
  role: 'dialog' | 'alertdialog' = 'dialog'
): Promise<Finding[]> {
  await open()
  const dialog = page.getByRole(role, { name })
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(300)
  const findings = await audit(page, where)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  return findings
}

for (const mode of MODES) {
  test(`every view, settings section and main dialog passes axe (${mode})`, async () => {
    test.setTimeout(300_000)
    const page = await start(mode, { agents: true })
    await page.locator('main').first().waitFor()
    const { projectId, taskId } = await createSampleProject(page)
    const findings: Finding[] = []

    const views = registeredIds()
    expect(views.project.length).toBeGreaterThan(10)
    expect(views.settings.length).toBeGreaterThan(5)
    for (const id of views.global) {
      if (id === 'agents') continue // A sidebar entry for a project's Agents view.
      await openPath(page, `/${id}`)
      findings.push(...(await audit(page, id)))
    }
    for (const id of views.project) {
      await openPath(page, `/projects/${projectId}/${id}`)
      findings.push(...(await audit(page, `project › ${id}`)))
    }
    // The Calendar's Year and Agenda (N3.1a), beside its default Month.
    await openPath(page, `/projects/${projectId}/calendar`)
    for (const period of ['Year', 'Agenda', 'Month']) {
      await page.getByRole('radio', { name: period }).click()
      if (period !== 'Month')
        findings.push(...(await audit(page, `project › calendar › ${period}`)))
    }
    for (const id of views.settings) {
      await openPath(page, `/settings/${id}`)
      findings.push(...(await audit(page, `settings › ${id}`)))
    }

    // The task drawer, from its own route.
    await openPath(page, `/projects/${projectId}/tasks/${taskId}`)
    await expect(page.getByRole('dialog').first()).toBeVisible()
    findings.push(...(await audit(page, 'task drawer')))

    await openPath(page, `/projects/${projectId}/board`)
    findings.push(
      ...(await auditDialog(page, 'New task', 'new task', async () => {
        await page.getByRole('button', { name: 'New task' }).first().click()
      }))
    )
    findings.push(
      ...(await auditDialog(page, /Quick add/, 'quick add', async () => {
        await page.keyboard.press('Control+Shift+N')
      }))
    )
    findings.push(
      ...(await auditDialog(page, 'Keyboard shortcuts', 'shortcut overlay', async () => {
        await page
          .locator(':focus')
          .evaluateAll((nodes) =>
            nodes.forEach((node) => (node as unknown as { blur(): void }).blur())
          )
        await page.keyboard.press('?')
      }))
    )
    findings.push(
      ...(await auditDialog(page, /Import/, 'import', async () => {
        await page.getByRole('button', { name: 'More project actions' }).click()
        await page.getByRole('menuitem', { name: 'Import tasks…' }).click()
      }))
    )

    await openPath(page, '/settings/data')
    findings.push(
      ...(await auditDialog(
        page,
        /Delete activity older/,
        'confirm',
        async () => {
          await page.getByRole('button', { name: 'Delete old activity…' }).click()
        },
        'alertdialog'
      ))
    )
    await openPath(page, '/settings/ai')
    findings.push(
      ...(await auditDialog(page, 'Set up Nexus AI', 'AI setup', async () => {
        await page.getByRole('button', { name: 'Set up AI' }).click()
      }))
    )

    expect(findings, describeFindings(findings)).toEqual([])
  })

  test(`the welcome and agent setup pass axe (${mode})`, async () => {
    test.setTimeout(120_000)
    const page = await start(mode, { fresh: true })
    const findings: Finding[] = []
    await expect(page.getByRole('heading', { name: 'Welcome to Nexus' })).toBeVisible()
    findings.push(...(await audit(page, 'welcome › about you')))
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'How do you want to start?' })).toBeVisible()
    findings.push(...(await audit(page, 'welcome › start')))
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('heading', { name: 'A few optional extras' })).toBeVisible()
    findings.push(...(await audit(page, 'welcome › extras')))
    await page.getByRole('button', { name: 'Open the project' }).click()
    await expect(page.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible()

    await openPath(page, '/settings/agents')
    findings.push(
      ...(await auditDialog(page, 'Turn on AI agents', 'agent setup', async () => {
        await page.getByRole('switch', { name: 'Use AI agents for software projects' }).click()
      }))
    )
    expect(findings, describeFindings(findings)).toEqual([])
  })
}

/** The page zoom main has applied, in percent. */
async function zoomPercent(): Promise<number> {
  const level = await target!.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getZoomLevel()
  )
  return Math.round(100 * 1.2 ** level)
}

/** Clicks a visible View › zoom item, as the key would. */
async function clickZoom(label: string): Promise<void> {
  await target!.app.evaluate(({ Menu }, wanted) => {
    const view = Menu.getApplicationMenu()?.items.find((item) => item.label === '&View')
    const item = view?.submenu?.items.find((entry) => entry.label === wanted && entry.visible)
    if (!item) throw new Error(`No View item "${wanted}"`)
    item.click()
  }, label)
}

test('zooms to 200%, keeps the zoom after a restart, and still fits the smallest window', async () => {
  test.setTimeout(120_000)
  const small = { width: 900, height: 600 }
  target = await launchForAudit({ theme: 'light', viewport: small })
  let page = target.page
  await page.locator('main').first().waitFor()
  const { projectId } = await createSampleProject(page)
  for (let step = 0; step < 5; step++) await clickZoom('Zoom in')
  expect(await zoomPercent()).toBe(200)
  const saved = JSON.parse(fs.readFileSync(path.join(target!.dataDir, 'config.json'), 'utf8'))
  expect(Math.round(100 * 1.2 ** saved.ui.zoom)).toBe(200)

  await target!.app.close()
  target = await startApp(target!.dataDir, small)
  page = target.page
  await page.locator('main').first().waitFor()
  expect(await zoomPercent()).toBe(200)

  // At 200% in a 900 × 600 window, every page still fits across, its heading
  // shows, and Skip to content is the first Tab stop.
  for (const route of ['/home', `/projects/${projectId}/board`, '/settings/general']) {
    await openPath(page, route)
    const overflow = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } }
        }
      ).document
      return doc.documentElement.scrollWidth - doc.documentElement.clientWidth
    })
    expect(overflow, route).toBeLessThanOrEqual(0)
    await expect(page.getByRole('heading', { level: 1 }).first(), route).toBeInViewport()
  }
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()

  await clickZoom('Reset zoom')
  expect(await zoomPercent()).toBe(100)
})

/*
 * ARIA snapshots (P9.2): the roles and names of Home, the Board, the task
 * drawer and Settings › General, so a change to them shows up in review.
 * The templates leave out what changes by the day (greetings, dates, counts):
 * a template matches when the page has at least what it lists, in order.
 * `npx playwright test a11y --update-snapshots` rewrites them; prune the
 * day-to-day parts again before committing.
 */
test('Home, the Board, the task drawer and Settings › General keep their roles and names', async () => {
  test.setTimeout(120_000)
  const page = await start('light')
  await page.locator('main').first().waitFor()
  const { projectId, taskId } = await createSampleProject(page)

  await openPath(page, '/home')
  // The page language comes from the app language (src/shared/app-language.ts).
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('#main-content')).toMatchAriaSnapshot({ name: 'home.aria.yml' })
  await openPath(page, `/projects/${projectId}/board`)
  await expect(page.locator('#main-content')).toMatchAriaSnapshot({ name: 'board.aria.yml' })
  await openPath(page, `/projects/${projectId}/tasks/${taskId}`)
  await expect(page.getByRole('dialog').first()).toMatchAriaSnapshot({
    name: 'task-drawer.aria.yml'
  })
  await openPath(page, '/settings/general')
  await expect(page.locator('#main-content')).toMatchAriaSnapshot({
    name: 'settings-general.aria.yml'
  })
})
