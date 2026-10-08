import { expect, test, type Page } from '@playwright/test'
import {
  GLOBAL_VIEWS,
  PROJECT_VIEWS,
  SETTINGS_SECTIONS
} from '../../src/renderer/navigation/registry'
import {
  audit,
  closeAudit,
  createSampleProject,
  describeFindings,
  launchForAudit,
  openPath,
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

type Mode = 'light' | 'dark' | 'forced'
const MODES: Mode[] = ['light', 'dark', 'forced']

let target: A11yApp | null = null

test.afterEach(async () => {
  if (target) await closeAudit(target)
  target = null
})

async function start(mode: Mode, options: { fresh?: boolean; agents?: boolean } = {}) {
  target = await launchForAudit({ theme: mode === 'dark' ? 'dark' : 'light', ...options })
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

    for (const view of GLOBAL_VIEWS) {
      if (view.id === 'agents') continue // A sidebar entry for a project's Agents view.
      const route = view.id === 'help' ? '/help' : `/${view.id}`
      await openPath(page, route)
      findings.push(...(await audit(page, view.id)))
    }
    for (const view of PROJECT_VIEWS) {
      await openPath(page, `/projects/${projectId}/${view.id}`)
      findings.push(...(await audit(page, `project › ${view.id}`)))
    }
    for (const section of SETTINGS_SECTIONS) {
      await openPath(page, `/settings/${section.id}`)
      findings.push(...(await audit(page, `settings › ${section.id}`)))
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
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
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
