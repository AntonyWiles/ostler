import { test } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import * as net from 'node:net'
import { createRequire } from 'module'
import { DEFAULT_CONFIG, type OstlerAPI, type WatchedProject } from '../../src/shared/ostler-api'
import { electronArgs } from './electron-args'

const moduleRequire = createRequire(__filename)
const root = path.resolve(__dirname, '../..')
const APP_VERSION = (
  JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string }
).version
const shots = path.join(root, 'ui-audit-shots')

let app: ElectronApplication
let win: Page

/**
 * Both of Ostler's servers must be moved off their defaults before launching.
 * The automation API defaults to 8935, so a run against those defaults binds
 * the same port as a developer's own `npm run dev` instance and the app dies
 * on an EADDRINUSE dialog in the main process -- which surfaces here only as
 * an unexplained test timeout.
 */
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      if (!address || typeof address === 'string') {
        probe.close()
        reject(new Error('Could not reserve a port'))
        return
      }
      probe.close((error) => (error ? reject(error) : resolve(address.port)))
    })
  })
}

test('capture ui', async () => {
  test.setTimeout(180_000)
  fs.mkdirSync(shots, { recursive: true })
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-audit-'))
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-audit-proj-'))
  fs.writeFileSync(path.join(projectDir, 'README.md'), '# demo\n')
  // A real repo with a commit and a dirty tree, so the project header's branch,
  // working-tree counts and last-commit age are exercised rather than skipped.
  const git = (...args: string[]) => execFileSync('git', args, { cwd: projectDir, stdio: 'pipe' })
  git('init', '-b', 'main')
  git('config', 'user.email', 'audit@example.invalid')
  git('config', 'user.name', 'UI Audit')
  git('add', 'README.md')
  git('commit', '-m', 'Initial commit')
  const project: WatchedProject = {
    id: 'audit-project',
    name: 'Ostler',
    path: projectDir,
    color: '#8b5cf6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: ['app'],
    addedAt: Date.now(),
    lastActivity: Date.now()
  }
  const project2: WatchedProject = {
    ...project,
    id: 'audit-project-2',
    name: 'Harbor Relay',
    color: '#06b6d4'
  }
  const harnessPort = await freePort()
  const automationPort = await freePort()
  fs.writeFileSync(
    path.join(dataDir, 'config.json'),
    JSON.stringify(
      {
        ...DEFAULT_CONFIG,
        // Past the first-run welcome and What's new, which otherwise cover the shell.
        ui: { ...DEFAULT_CONFIG.ui, firstRunCompleted: true, lastSeenVersion: APP_VERSION },
        projects: [project, project2],
        // Agents are off for new installs (D10); the audit captures their screens too.
        harness: { ...DEFAULT_CONFIG.harness, enabled: true, port: harnessPort },
        automationApi: { ...DEFAULT_CONFIG.automationApi, enabled: true, port: automationPort }
      },
      null,
      2
    )
  )
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    executablePath: moduleRequire('electron') as string,
    args: electronArgs(root),
    env: { ...env, NODE_ENV: 'production', OSTLER_USER_DATA: dataDir, ELECTRON_DISABLE_GPU: '1' }
  })
  win = await app.firstWindow()
  await win.setViewportSize({ width: 1600, height: 1000 })
  await win.waitForLoadState('domcontentloaded')
  await win.waitForTimeout(3000)

  // Seed planning data
  const seedReport = await win.evaluate(async () => {
    const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
    const pid = 'audit-project'
    const g = await api.createPlanningGoal(pid, {
      title: 'Ship v1 of the harness',
      outcome: 'Agents run unattended end to end'
    })
    const goalId = g.ok ? g.value.id : null
    const m = await api.createPlanningMilestone(pid, {
      name: 'Queue reliability',
      outcome: 'No stuck tasks',
      goalId,
      targetDate: new Date(Date.now() + 12 * 864e5).toISOString()
    })
    const mid = m.ok ? m.value.id : null
    const rows: Array<[string, string, string]> = [
      ['Fix worktree cleanup race', 'active', 'high'],
      ['Derive runnable queue once', 'review', 'high'],
      ['Persist agent transcripts', 'ready', 'medium'],
      ['Add commit workflow for agent workspaces', 'done', 'medium'],
      ['Harness token rotation', 'blocked', 'high'],
      ['Reduce planning board re-renders', 'ready', 'low'],
      ['Session review keyboard shortcuts', 'backlog', 'low'],
      ['Drift overview accuracy', 'active', 'medium'],
      ['Milestone rollup metrics', 'ready', 'medium'],
      ['Sidebar project grouping', 'backlog', 'low']
    ]
    const created: Array<{ id: string; title: string }> = []
    for (const [title, status, priority] of rows) {
      const result = await api.createPlanningWorkItem(pid, {
        title,
        description: 'Seeded for UI audit review of layout density.',
        milestoneId: mid,
        status: status as never,
        priority: priority as never,
        acceptanceCriteria: ['Behaviour verified', 'Tests updated'],
        labels: ['harness']
      })
      if (result.ok) created.push({ id: result.value.id, title: result.value.title })
    }
    // Lane C signals need something to report: an item waiting on two others
    // (one still open), and one with an overdue target date.
    const waiter = created.find((c) => c.title === 'Persist agent transcripts')
    const done = created.find((c) => c.title === 'Add commit workflow for agent workspaces')
    const openDep = created.find((c) => c.title === 'Harness token rotation')
    if (waiter && done && openDep) {
      await api.updatePlanningWorkItem(waiter.id, { dependencyIds: [done.id, openDep.id] })
    }
    const overdue = created.find((c) => c.title === 'Drift overview accuracy')
    if (overdue) {
      await api.updatePlanningWorkItem(overdue.id, {
        targetDate: new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10)
      })
    }

    // Queue two harness tasks and drive one to completion, so the task queue
    // has both a runnable row and a completed row to hide.
    const finished = await api.addHarnessTask(pid, 'Rotate harness token', 'seeded', 'medium')
    await api.addHarnessTask(pid, 'Backfill session transcripts', 'seeded', 'high')
    if (finished.ok) {
      const session = await api.startHarnessTaskSession(pid, finished.value.id)
      if (!session.ok) return `session failed: ${session.error}`
      const completed = await api.updateHarnessTask(
        pid,
        finished.value.id,
        'complete',
        session.value.id
      )
      if (!completed.ok) return `complete failed: ${completed.error}`
    }
    const seeded = await api.getHarnessState(pid)
    return seeded.ok
      ? seeded.value.taskQueue.map((t) => `${t.title}=${t.status}`).join(', ')
      : 'no harness state'
  })
  console.log('SEED QUEUE:', seedReport)
  // Only now: starting a harness session refuses to run against a dirty human
  // checkout, but the project header needs one to have anything to report.
  fs.writeFileSync(path.join(projectDir, 'README.md'), '# demo\nedited\n')
  fs.writeFileSync(path.join(projectDir, 'scratch.txt'), 'untracked\n')
  await win.waitForTimeout(1500)
  await win.reload()
  await win.waitForTimeout(3000)

  const shot = async (name: string) => {
    await win.screenshot({ path: path.join(shots, name + '.png') })
  }

  const statusbar = await win.locator('.ostler-statusbar').innerText()
  console.log('STATUS BAR:', JSON.stringify(statusbar))

  await shot('01-home')
  await win.getByRole('link', { name: 'Ostler', exact: true }).click()
  await win.waitForTimeout(1500)
  const header = await win.locator('.ostler-workspace-header').innerText()
  console.log('PROJECT HEADER:', JSON.stringify(header))
  for (const tab of [
    'Overview',
    'Board',
    'Milestones',
    'Library',
    'Decisions',
    'Files',
    'Agents'
  ]) {
    try {
      const tabButton = win.getByRole('tab', { name: tab })
      if ((await tabButton.count()) > 0) {
        await tabButton.click()
      } else {
        await win.locator('.ostler-workspace-tabs__more').click()
        await win.waitForTimeout(400)
        await win
          .getByRole('menuitem', { name: new RegExp('^' + tab) })
          .first()
          .click()
      }
      await win.waitForTimeout(900)
      await shot('02-' + tab.toLowerCase())
    } catch (e) {
      console.log('tab fail', tab, String(e))
    }
  }
  // work item drawer
  try {
    await win.getByRole('tab', { name: 'Board' }).click()
    await win.waitForTimeout(600)
    await win.getByText('Fix worktree cleanup race').first().click()
    await win.waitForTimeout(1200)
    await shot('03-workitem-drawer')
    // Lane B: Escape must close the drawer (it previously trapped every click).
    await win.keyboard.press('Escape')
    await win.waitForTimeout(600)
    const drawerGone = await win.locator('.task-drawer').count()
    console.log('ESCAPE CLOSED DRAWER:', drawerGone === 0)
  } catch (e) {
    console.log('drawer fail', String(e))
  }

  // Timeline: the grid fits the page, so its horizontal scrollbar is in view.
  try {
    const timelineTab = win.getByRole('tab', { name: 'Timeline' })
    if ((await timelineTab.count()) > 0) {
      await timelineTab.click()
    } else {
      await win.locator('.ostler-workspace-tabs__more').click()
      await win.waitForTimeout(400)
      await win
        .getByRole('menuitem', { name: /^Timeline/ })
        .first()
        .click()
    }
    await win.waitForTimeout(1200)
    await shot('12-timeline')
    const fits = await win.evaluate(() => {
      const g = globalThis as unknown as {
        document: {
          querySelector: (s: string) => { getBoundingClientRect: () => { bottom: number } } | null
        }
        innerHeight: number
      }
      const grid = g.document.querySelector('.ui-timeline')
      return !!grid && grid.getBoundingClientRect().bottom <= g.innerHeight
    })
    console.log('TIMELINE GRID FITS WINDOW:', fits)
  } catch (e) {
    console.log('timeline fail', String(e))
  }

  // Task queue: completed tasks hidden by default, revealed by the toggle.
  try {
    await win.getByRole('tab', { name: /^Agents/ }).click()
    await win.waitForTimeout(1500)
    await shot('10-task-queue')
    const before = await win.locator('.ostler-execution-task-list li').count()
    const toggle = win.getByRole('checkbox', { name: /Include accepted/ })
    console.log('QUEUE TOGGLE PRESENT:', await toggle.count())
    console.log('QUEUE TOGGLE CHECKED BY DEFAULT:', await toggle.isChecked())
    await toggle.check()
    await win.waitForTimeout(600)
    const after = await win.locator('.ostler-execution-task-list li').count()
    console.log('QUEUE ROWS hidden/shown:', before, '/', after)
    await shot('11-task-queue-include-completed')
  } catch (e) {
    console.log('queue fail', String(e))
  }

  // Command palette
  try {
    await win.keyboard.press('Control+k')
    await win.waitForTimeout(600)
    await shot('07-command-palette')
    await win.keyboard.type('worktree')
    await win.waitForTimeout(500)
    await shot('08-command-palette-search')
    const paletteRows = await win.locator('.palette__item').allInnerTexts()
    console.log('PALETTE MATCHES:', JSON.stringify(paletteRows.slice(0, 4)))
    await win.keyboard.press('Escape')
    await win.waitForTimeout(400)
    console.log(
      'ESCAPE CLOSED PALETTE:',
      (await win.getByRole('dialog', { name: 'Command palette' }).count()) === 0
    )
  } catch (e) {
    console.log('palette fail', String(e))
  }

  // Board keyboard navigation
  try {
    await win.getByRole('tab', { name: 'Board' }).click()
    await win.waitForTimeout(600)
    await win.keyboard.press('j')
    await win.keyboard.press('j')
    await win.keyboard.press('l')
    await win.waitForTimeout(400)
    const signals = await win.locator('.task-card__meta').allInnerTexts()
    console.log('CARD SIGNALS:', JSON.stringify(signals))
    const focusedTitle = await win.locator('.task-card.is-cursor .task-card__title').innerText()
    console.log('BOARD FOCUS AFTER j j l:', focusedTitle)
    await shot('09-board-keyboard-focus')
    // Ctrl+1–9 switch project views, matching the tab row left to right.
    await win.keyboard.press('Escape')
    await win.keyboard.press('Control+2')
    await win.waitForTimeout(500)
    const afterTwo = await win.locator('[role="tab"][aria-selected="true"]').innerText()
    await win.keyboard.press('Control+5')
    await win.waitForTimeout(500)
    const afterFive = await win.locator('[role="tab"][aria-selected="true"]').innerText()
    console.log('VIEW KEYS CTRL+2 THEN CTRL+5:', afterTwo, '/', afterFive)
    await win.getByRole('tab', { name: 'Board' }).click()
    await win.waitForTimeout(400)
    // Typing a digit into a filter must not switch views.
    await win.getByRole('searchbox', { name: 'Search tasks' }).fill('3')
    await win.waitForTimeout(400)
    const stillBoard = await win.locator('[role="tab"][aria-selected="true"]').innerText()
    console.log('DIGIT IN SEARCH KEPT VIEW:', stillBoard)
    await win.getByRole('searchbox', { name: 'Search tasks' }).fill('')
  } catch (e) {
    console.log('board nav fail', String(e))
  }

  // settings
  try {
    await win.getByRole('link', { name: 'Settings' }).click()
    await win.waitForTimeout(1200)
    await shot('06-settings')
  } catch (e) {
    console.log('settings fail', String(e))
  }

  // The demos: added from Ctrl+K, offered for removal on Home beside a project of one's own,
  // listed in Settings › Projects, then both removed from a demo's Remove tab.
  try {
    await win.keyboard.press('Control+K')
    await win.getByRole('combobox', { name: 'Command palette search' }).fill('sample project')
    await win.getByRole('option', { name: /Open the sample project/ }).click()
    await win.waitForTimeout(2500)
    await win.getByRole('link', { name: 'Home', exact: true }).first().click()
    await win.getByRole('region', { name: 'Done with the demos?' }).waitFor()
    await win.waitForTimeout(600)
    await shot('19-home-demo-offer')
    await win.getByRole('link', { name: 'Settings', exact: true }).first().click()
    await win.getByRole('link', { name: 'Projects', exact: true }).click()
    await win.waitForTimeout(800)
    await shot('12-settings-projects')
    await win.getByRole('button', { name: 'Settings for Welcome to Ostler (Demo Project)' }).click()
    const demoDialog = win.getByRole('dialog', {
      name: 'Welcome to Ostler (Demo Project) settings'
    })
    await demoDialog.getByRole('tab', { name: 'Remove' }).click()
    await demoDialog.getByRole('button', { name: 'Remove the demos…' }).waitFor()
    await win.waitForTimeout(400)
    await shot('19b-demo-remove')
    await demoDialog.getByRole('button', { name: 'Remove the demos…' }).click()
    await win.getByRole('alertdialog').waitFor()
    await win.waitForTimeout(300)
    await shot('19c-demo-remove-confirm')
    await win.getByRole('alertdialog').getByRole('button', { name: 'Remove the demos' }).click()
    await win.waitForTimeout(1500)
    const left = await win.evaluate(async () => {
      const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
      const config = await api.getConfig()
      return config.ok ? config.value.projects.map((p) => p.name).join(', ') : ''
    })
    console.log('AFTER REMOVING DEMOS:', left)
    await shot('19d-demos-removed')
  } catch (e) {
    console.log('demo removal fail', String(e))
  }

  // Project settings' care sections: Remove opens from Settings › Projects, then each other one.
  try {
    await win.getByRole('link', { name: 'Projects', exact: true }).click()
    await win.getByRole('button', { name: 'Settings for Ostler' }).click()
    const dialog = win.getByRole('dialog', { name: 'Ostler settings' })
    await dialog.getByRole('tab', { name: 'Remove' }).click()
    await dialog.getByRole('button', { name: 'Archive project' }).waitFor()
    await win.waitForTimeout(600)
    await shot('13-project-remove')
    await dialog.getByRole('textbox', { name: 'Type Ostler to confirm' }).fill('Ostler')
    await shot('13b-project-remove-choices')
    await dialog.getByRole('button', { name: 'Remove permanently…' }).click()
    await win.getByRole('alertdialog').waitFor()
    await win.waitForTimeout(300)
    await shot('13c-project-remove-confirm')
    await win.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    await dialog.getByRole('tab', { name: 'Backup' }).click()
    await dialog.getByRole('button', { name: 'Back up this project' }).click()
    await dialog.getByRole('list', { name: "This project's backups" }).waitFor()
    await win.waitForTimeout(600)
    await shot('14-project-backup')
    await dialog.getByRole('tab', { name: 'Check and repair' }).click()
    await dialog.getByRole('button', { name: 'Check records' }).click()
    await win.waitForTimeout(800)
    await shot('15-project-check')
    await dialog.getByRole('tab', { name: 'Export and import' }).click()
    await win.waitForTimeout(400)
    await shot('16-project-export-import')
    // Archive from Remove: the project leaves the sidebar.
    await dialog.getByRole('tab', { name: 'Remove' }).click()
    await dialog.getByRole('button', { name: 'Archive project' }).click()
    await win.waitForTimeout(1500)
    const enabled = await win.evaluate(async () => {
      const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
      const config = await api.getConfig()
      return config.ok ? config.value.projects.map((p) => `${p.name}=${p.enabled}`).join(', ') : ''
    })
    const sidebar = await win.locator('.ostler-sidebar, nav').first().innerText()
    console.log('ARCHIVED FROM REMOVE:', enabled, '| SIDEBAR:', JSON.stringify(sidebar))
    await shot('17-project-archived')
    // The same from the project's own More menu, inside its workspace.
    await win.getByRole('link', { name: 'Harbor Relay' }).first().click()
    await win.waitForTimeout(1200)
    await win.getByRole('button', { name: 'More project actions' }).click()
    await win.getByRole('menuitem', { name: 'Remove…' }).click()
    await win
      .getByRole('dialog', { name: 'Harbor Relay settings' })
      .getByRole('button', { name: 'Archive project' })
      .click()
    await win.waitForTimeout(1500)
    const enabled2 = await win.evaluate(async () => {
      const api = (globalThis as unknown as { ostlerAPI: OstlerAPI }).ostlerAPI
      const config = await api.getConfig()
      return config.ok ? config.value.projects.map((p) => `${p.name}=${p.enabled}`).join(', ') : ''
    })
    const sidebar2 = await win.locator('.ostler-sidebar, nav').first().innerText()
    console.log(
      'ARCHIVED FROM MORE MENU:',
      enabled2,
      '| SIDEBAR:',
      JSON.stringify(sidebar2),
      '| URL:',
      win.url()
    )
    await shot('18-project-archived-from-menu')
  } catch (e) {
    console.log('project care fail', String(e))
  }

  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.rmSync(projectDir, { recursive: true, force: true })
})
