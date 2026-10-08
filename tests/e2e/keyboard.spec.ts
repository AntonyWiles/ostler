import { expect, test, type Locator, type Page } from '@playwright/test'
import type { NexusAPI } from '../../src/shared/nexus-api'
import { closeAudit, createSampleProject, launchForAudit, openPath, type A11yApp } from './a11y-app'

/**
 * The keyboard walkthroughs (P9.2, docs/accessibility.md): each flow done
 * with the keyboard alone. Nothing here clicks or fills: focus moves with
 * Tab, Shift+Tab, arrows and the app's shortcuts, every stop is checked for
 * a visible focus indicator, and Tab never gets stuck.
 */

let target: A11yApp | null = null

test.afterEach(async () => {
  if (target) await closeAudit(target)
  target = null
})

type Api = NexusAPI
async function api<T>(page: Page, call: (api: Api) => Promise<T>): Promise<T> {
  return page.evaluate((source) => {
    const nexus = (globalThis as unknown as { nexusAPI: Api }).nexusAPI
    return (0, eval)(source)(nexus)
  }, `(${call.toString()})`) as Promise<T>
}

/**
 * Whether the focused element shows a focus indicator: an outline or ring on
 * it, or on the part that draws it (a custom checkbox's box beside its hidden
 * input, a text field's frame around its input).
 */
async function focusIsVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    type Node = { nextElementSibling: Node | null; parentElement: Node | null }
    const win = globalThis as unknown as {
      document: { activeElement: Node | null }
      getComputedStyle(node: Node): {
        outlineStyle: string
        outlineWidth: string
        boxShadow: string
      }
    }
    const el = win.document.activeElement
    if (!el) return false
    const candidates = [
      el,
      el.nextElementSibling,
      el.parentElement,
      el.parentElement?.parentElement
    ]
    return candidates.some((node) => {
      if (!node) return false
      const style = win.getComputedStyle(node)
      const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
      return outline || style.boxShadow !== 'none'
    })
  })
}

/**
 * Presses Tab (or Shift+Tab) until `locator` has focus, checking that every
 * stop on the way shows focus. Fails if it is not reached: unreachable, or
 * focus is trapped somewhere else.
 */
async function tabTo(page: Page, locator: Locator, options: { back?: boolean; max?: number } = {}) {
  const max = options.max ?? 120
  for (let presses = 0; presses <= max; presses++) {
    if (
      await locator.evaluate(
        (node) => node === (node.ownerDocument as { activeElement: unknown }).activeElement
      )
    ) {
      expect(await focusIsVisible(page), 'focus is visible on the target').toBe(true)
      return
    }
    await page.keyboard.press(options.back ? 'Shift+Tab' : 'Tab')
    const focused = await page.evaluate(() => {
      const el = (
        globalThis as unknown as {
          document: {
            activeElement: {
              tagName: string
              className: string
              getAttribute(name: string): string | null
            } | null
          }
        }
      ).document.activeElement
      return el
        ? `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${el.getAttribute('aria-label') ?? ''}"`
        : 'nothing'
    })
    if (focused.startsWith('body')) continue
    expect(await focusIsVisible(page), `focus is visible on ${focused}`).toBe(true)
  }
  throw new Error(`Not reached with ${options.back ? 'Shift+Tab' : 'Tab'}: ${locator}`)
}

/**
 * Types an ISO date into a native date field, in the segment order Windows'
 * regional format gives it.
 */
async function typeDate(page: Page, iso: string) {
  const [year, month, day] = iso.split('-')
  const locale = await target!.app.evaluate(({ app }) => app.getSystemLocale())
  const order = new Intl.DateTimeFormat(locale)
    .formatToParts(new Date(2026, 10, 2))
    .map((part) => part.type)
    .filter((type) => type === 'year' || type === 'month' || type === 'day')
  const parts: Record<string, string> = { year, month, day }
  await page.keyboard.type(order.map((type) => parts[type]).join(''))
}

async function start(options: { agents?: boolean } = {}) {
  target = await launchForAudit({ theme: 'light', agents: options.agents })
  await target.page.locator('main').first().waitFor()
  return target.page
}

test('creates a project, adds a task and edits every field in the drawer, by keyboard', async () => {
  test.setTimeout(120_000)
  const page = await start()

  // Skip to content is the first stop.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()

  // A new project, through the wizard.
  await tabTo(page, page.getByRole('button', { name: 'New project', exact: true }))
  await page.keyboard.press('Enter')
  const wizard = page.getByRole('dialog', { name: 'New project' })
  await expect(wizard).toBeVisible()
  await tabTo(page, wizard.getByRole('button', { name: 'Next' }))
  await page.keyboard.press('Enter')
  await tabTo(page, wizard.getByRole('button', { name: 'Next' }))
  await page.keyboard.press('Enter')
  await tabTo(page, wizard.getByRole('textbox', { name: 'Project name' }), { back: true })
  await page.keyboard.type('Keyboard project')
  await tabTo(page, wizard.getByRole('button', { name: 'Create project' }))
  await page.keyboard.press('Enter')
  const done = page.getByRole('dialog', { name: 'Keyboard project' })
  await tabTo(page, done.getByRole('button', { name: 'Open project' }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Keyboard project', level: 1 })).toBeVisible()
  // After the page change, focus is on the new page's heading.
  await expect(page.getByRole('heading', { name: 'Keyboard project', level: 1 })).toBeFocused()

  // A task, from the header's New task button. (Ctrl+N opens Quick add,
  // which adds the task but leaves an open Board stale: see the P9.2 notes.)
  await tabTo(page, page.getByRole('button', { name: 'New task' }).first())
  await page.keyboard.press('Enter')
  const newTask = page.getByRole('dialog', { name: 'New task' })
  await expect(newTask.getByRole('textbox', { name: 'Title' })).toBeFocused()
  await page.keyboard.type('Keyboard task')
  await tabTo(page, newTask.getByRole('button', { name: 'Create' }))
  await page.keyboard.press('Enter')
  await expect(newTask).toBeHidden()

  // Open it from the Board: j moves to the first card, Enter opens it.
  await page.keyboard.press('Control+2')
  await expect(page.getByRole('tab', { name: 'Board', selected: true })).toBeVisible()
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  const drawer = page.getByRole('dialog', { name: 'Keyboard task' })
  await expect(drawer).toBeVisible()

  // Every field, in order.
  await tabTo(page, drawer.getByRole('combobox', { name: 'Status' }), { back: true })
  await page.keyboard.press('ArrowDown') // Ready
  await tabTo(page, drawer.getByRole('textbox', { name: 'Title' }))
  await page.keyboard.press('End')
  await page.keyboard.type(' edited')
  await tabTo(page, drawer.getByRole('button', { name: 'Assign to me' }))
  await page.keyboard.press('Enter')
  await tabTo(page, drawer.getByRole('combobox', { name: 'Priority' }))
  await page.keyboard.press('ArrowDown') // High
  await tabTo(page, drawer.getByRole('textbox', { name: 'Start date' }))
  await typeDate(page, '2026-11-02')
  await tabTo(page, drawer.getByRole('textbox', { name: 'Due date' }))
  await typeDate(page, '2026-11-06')
  await tabTo(page, drawer.getByRole('spinbutton', { name: 'Estimate' }))
  await page.keyboard.type('3')
  await tabTo(page, drawer.getByRole('combobox', { name: 'Add a label' }))
  await page.keyboard.type('keys')
  await page.keyboard.press('Enter')
  await tabTo(page, drawer.getByRole('textbox', { name: 'Description' }))
  await page.keyboard.type('Done by keyboard.')
  await tabTo(page, drawer.getByRole('button', { name: 'Add item' }))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Checked by keyboard')
  await page.keyboard.press('Enter')
  await tabTo(page, drawer.getByRole('button', { name: 'Save changes' }))
  await page.keyboard.press('Enter')
  await expect(drawer).toBeHidden()
  // Focus goes back to the card the drawer was opened from.
  await expect(page.getByRole('article', { name: 'Keyboard task edited' })).toBeFocused()

  const saved = await api(page, async (nexus) => {
    const projects = await nexus.getConfig()
    if (!projects.ok) return null
    const project = projects.value.projects.find((entry) => entry.name === 'Keyboard project')!
    const items = await nexus.getPlanningWorkItems(project.id)
    return items.ok ? items.value[0] : null
  })
  expect(saved).toMatchObject({
    title: 'Keyboard task edited',
    status: 'ready',
    priority: 'high',
    assigneeId: expect.any(String),
    startDate: '2026-11-02',
    targetDate: '2026-11-06',
    estimate: 3,
    labels: ['keys'],
    description: 'Done by keyboard.'
  })
  expect(saved?.acceptanceCriteria).toContain('Checked by keyboard')
})

/** Presses `key` until the focused menu item's name matches `name`. */
async function arrowToMenuItem(page: Page, name: RegExp, key = 'ArrowDown') {
  for (let presses = 0; presses < 40; presses++) {
    const focused = page.locator('[role="menuitem"]:focus')
    if ((await focused.count()) > 0 && name.test((await focused.innerText()).trim())) return
    await page.keyboard.press(key)
  }
  throw new Error(`No menu item matches ${name}`)
}

test('moves a card to another column from its menu, by keyboard', async () => {
  test.setTimeout(120_000)
  const page = await start()
  const { projectId } = await createSampleProject(page)
  await openPath(page, `/projects/${projectId}/board`)
  await tabTo(page, page.getByRole('tab', { name: 'Board' }))
  await page.keyboard.press('j')
  const card = page.locator('.task-card.is-cursor')
  await expect(card).toBeFocused()
  const title = (await card.getAttribute('aria-label'))!

  // Shift+F10 opens the card's menu; Move to › In progress.
  await page.keyboard.press('Shift+F10')
  await expect(page.getByRole('menu')).toBeVisible()
  await arrowToMenuItem(page, /^In progress/)
  await page.keyboard.press('Enter')
  const column = page.getByRole('region', { name: 'In progress' })
  await expect(column.getByRole('article', { name: title })).toBeVisible()
  // Focus stays with the card, in its new column.
  await expect(column.getByRole('article', { name: title })).toBeFocused()
})
