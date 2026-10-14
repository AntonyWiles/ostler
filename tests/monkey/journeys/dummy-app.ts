import * as fs from 'fs'
import * as path from 'path'
import type { NexusAPI } from '../../../src/shared/nexus-api'
import { AI_PRESETS } from '../../../src/shared/ai-presets'
import { queueOpenFile, readConfig, exportsDir } from '../lib/app'
import type { FakeAi } from '../lib/fake-ai'
import { FAKE_AI_MODEL } from '../lib/fake-ai'
import { SimAgent, type SimTask } from '../lib/sim-agent'
import { StepError, type Session, type Ui } from '../lib/session'
import {
  GOAL,
  MILESTONES,
  PROJECT_FOLDER,
  PROJECT_NAME,
  readBrief,
  simulatedFiles,
  TASKS
} from '../dummy-app/plan'
import { runPhases, type Phase, type PhaseContext } from './phases'

/**
 * The dummy project, Pomodoro Desk, carried from a new install to finished
 * milestones, the way a person would do it: through the window, with the
 * keyboard and mouse, reading what is on screen. The app's own API is only
 * read, to check that what the screen says is true.
 *
 * Each phase is one sitting. A step that fails inside a phase is recorded
 * (with its screenshot) and the phase carries on where it can, so one broken
 * button does not hide everything after it.
 */

const SAMPLE_PROJECT = 'Welcome to Nexus'

function day(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

function conventionsText(): string {
  return fs.readFileSync(
    path.resolve(__dirname, '../../../docs/e2e-run/dummy-project/agent-conventions.md'),
    'utf8'
  )
}

/**
 * One step inside a phase. If it fails, the failure becomes a finding with
 * its screenshot and the phase moves on: the next step usually does not
 * depend on this one, and a person would try the next thing too.
 */
async function attempt(
  context: PhaseContext,
  label: string,
  work: () => Promise<void>,
  severity: 'S2' | 'S3' = 'S3',
  { recover = true }: { recover?: boolean } = {}
): Promise<boolean> {
  const { session } = context
  try {
    await work()
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] : String(error)
    const shot =
      error instanceof StepError && error.screenshot
        ? error.screenshot
        : await session.recorder.screenshot(session.page, `failed-${label}`, { force: true })
    session.recorder.finding({
      kind: 'broken',
      severity,
      title: `${label}: ${message}`.slice(0, 200),
      details:
        'A step a person would take did not work. Either Nexus is wrong here, or the screen changed ' +
        'and the journey needs updating (tests/monkey/journeys/dummy-app.ts). The screenshot shows which.\n\n' +
        (error instanceof Error ? (error.stack ?? message) : message),
      where: await session.screen(),
      screenshot: shot,
      key: `step|${label}`
    })
    // Back out of whatever is half open, as a person would; not inside a
    // dialog the next steps still need.
    if (recover) {
      await session.page.keyboard.press('Escape').catch(() => {})
      await session.page.waitForTimeout(150).catch(() => {})
      await session.page.keyboard.press('Escape').catch(() => {})
    }
    return false
  }
}

/** Records a finding when what Nexus shows or stores is not what it should be. */
function verify(
  context: PhaseContext,
  ok: boolean,
  title: string,
  details: string,
  severity: 'S1' | 'S2' | 'S3' | 'S4' = 'S2'
): void {
  context.session.recorder.journal(`- check: ${ok ? 'ok' : 'FAILED'} — ${title}`)
  if (ok) return
  context.session.recorder.finding({
    kind: 'broken',
    severity,
    title,
    details,
    where: 'state check',
    key: `verify|${title}`
  })
}

/** A note about friction a person would feel, recorded as it is noticed. */
function friction(
  context: PhaseContext,
  kind: 'hard' | 'improve' | 'feature' | 'docs',
  severity: 'S2' | 'S3' | 'S4',
  title: string,
  details: string
): void {
  context.session.recorder.finding({
    kind,
    severity,
    title,
    details,
    where: 'journey',
    key: `friction|${title}`
  })
}

async function projects(
  session: Session
): Promise<{ id: string; name: string; path: string | null }[]> {
  return session.api(
    'list projects',
    async () => {
      const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
      const result = await api.getProjects()
      if (!result.ok) throw new Error(result.error)
      return result.value.map((project) => ({
        id: project.id,
        name: project.name,
        path: project.path
      }))
    },
    null
  )
}

interface ItemSummary {
  id: string
  title: string
  status: string
  milestoneId: string | null
  dependencyIds: string[]
  assigneeId?: string | null
  targetDate?: string | null
  labels: string[]
}

async function workItems(session: Session, projectId: string): Promise<ItemSummary[]> {
  return session.api(
    'list tasks',
    async (id: string) => {
      const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
      const result = await api.getPlanningWorkItems(id)
      if (!result.ok) throw new Error(result.error)
      return result.value.map((item) => ({
        id: item.id,
        title: item.title,
        status: item.status,
        milestoneId: item.milestoneId,
        dependencyIds: item.dependencyIds,
        assigneeId: (item as { assigneeId?: string | null }).assigneeId ?? null,
        targetDate: item.targetDate ?? null,
        labels: item.labels
      }))
    },
    projectId
  )
}

interface HarnessSummary {
  queue: { id: string; title: string; status: string; planningWorkItemId: string | null }[]
  active: { id: string; title: string; status: string; provenance: string }[]
  review: { id: string; title: string; taskId: string | null }[]
  questions: { id: string; status: string; question: string }[]
}

async function harness(session: Session, projectId: string): Promise<HarnessSummary> {
  return session.api(
    'read agent state',
    async (id: string) => {
      const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
      const result = await api.getHarnessState(id)
      if (!result.ok) throw new Error(result.error)
      const state = result.value
      return {
        queue: state.taskQueue.map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          planningWorkItemId: task.planningWorkItemId ?? null
        })),
        active: state.activeSessions.map((s) => ({
          id: s.id,
          title: s.title,
          status: s.status,
          provenance: String(s.provenance)
        })),
        review: state.reviewSessions.map((s) => ({
          id: s.id,
          title: s.title,
          taskId: s.taskId ?? null
        })),
        questions: state.questions.map((q) => ({
          id: q.id,
          status: q.status,
          question: q.question
        }))
      }
    },
    projectId
  )
}

async function openProject(session: Session, name: string): Promise<void> {
  const { ui, hand } = session
  await hand.click(ui.region('Projects').link(name))
  await hand.expect(ui.heading(name), 10_000)
}

/** Opens a project tab. Matched by its start: "Agents" also reads "Agents 1 running or to review". */
async function openTab(session: Session, name: string): Promise<void> {
  const { ui, hand } = session
  const tab = ui.tab(new RegExp(`^${name}(?![A-Za-z])`))
  await hand.click(tab)
  await hand.expect(tab, 5000)
}

async function openSettings(session: Session, section: string): Promise<void> {
  const { ui, hand } = session
  await hand.click(ui.link('Settings'))
  const sections = ui.within(
    session.page.getByRole('navigation', { name: 'Settings sections' }),
    'the settings sections'
  )
  await hand.click(sections.link(section))
  await hand.expect(ui.heading(section), 8000)
}

/** Opens a task's drawer from the Board. */
async function openTask(session: Session, title: string): Promise<void> {
  const { ui, hand } = session
  await hand.click(ui.button(`Open ${title}`))
  await hand.expect(ui.dialog(title).heading(title), 8000)
}

/** Polls until `ready` says yes, for at most `minutes`; the wait is recorded. */
async function waitUntil(
  session: Session,
  reason: string,
  minutes: number,
  ready: () => Promise<boolean>
): Promise<boolean> {
  const deadline = Date.now() + minutes * 60_000
  let waited = 0
  while (Date.now() < deadline) {
    if (await ready()) {
      if (waited) session.recorder.journal(`- waited ${Math.round(waited / 1000)} s: ${reason}`)
      return true
    }
    await session.page.waitForTimeout(3000)
    waited += 3000
  }
  session.recorder.journal(`- gave up after ${minutes} min: ${reason}`)
  return false
}

// ---------------------------------------------------------------------------
// The phases
// ---------------------------------------------------------------------------

const welcome: Phase = {
  name: 'welcome',
  title: 'First run: the welcome and the sample project',
  skip: ({ session }) => (session.options.fresh ? null : 'not a new install'),
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    await hand.expect(ui.heading('Welcome to Nexus'), 20_000)
    await hand.fill(ui.textbox('What should we call you?'), 'Robin Monkey')
    await attempt(context, 'Choose the Light theme in the welcome', async () => {
      await hand.click(ui.radio(/^Light/))
      const theme = await session.page.locator('html').getAttribute('data-theme')
      verify(
        context,
        theme === 'light',
        'Choosing Light in the welcome applies it at once',
        `data-theme is ${theme}`,
        'S3'
      )
    })
    await hand.click(ui.button('Continue'))
    await hand.expect(ui.heading('How do you want to start?'))
    await hand.click(ui.radio('Explore the sample project'))
    await hand.click(ui.button('Create project'))
    await hand.expect(ui.heading('A few optional extras'), 15_000)
    await hand.click(ui.button('Open the project'))
    await hand.expect(ui.tab('Overview'), 15_000)
    const sample = (await projects(session)).find((project) => project.name === SAMPLE_PROJECT)
    verify(
      context,
      !!sample,
      'The welcome creates the sample project',
      'No project named "Welcome to Nexus" after the welcome.'
    )
    state.sampleProjectId = sample?.id
  }
}

const tour: Phase = {
  name: 'tour',
  title: 'Finding my way around: Home, Inbox, Help, search and shortcuts',
  run: async (context) => {
    const { session } = context
    const { ui, hand } = session
    await hand.click(ui.link('Home'))
    await hand.expect(ui.heading(/^Good (morning|afternoon|evening)/), 8000)
    const checklist = await hand.sees(ui.heading('Getting started'), 3000)
    session.recorder.journal(`- Home shows the getting-started checklist: ${checklist}`)

    await attempt(context, 'Command palette finds a view', async () => {
      await hand.press('Control+K')
      await hand.type('board')
      await hand.wait('reading the palette results', 600)
      await hand.press('Escape')
    })
    await attempt(context, 'The ? key shows the keyboard shortcuts', async () => {
      await hand.click(ui.heading(/^Good (morning|afternoon|evening)/))
      await hand.press('?')
      await hand.expect(ui.dialog('Keyboard shortcuts').heading('Keyboard shortcuts'), 4000)
      await hand.press('Escape')
    })
    await attempt(context, 'Help opens the user guide', async () => {
      await hand.click(ui.button('Help'))
      await hand.click(ui.menuitem('User guide'))
      await hand.expect(ui.heading('Getting started', true), 8000)
    })
    await attempt(context, 'Inbox opens', async () => {
      await hand.click(ui.link(/^Inbox/, false))
      await hand.expect(ui.heading('Inbox'), 8000)
    })
    if (context.state.sampleProjectId) {
      await attempt(context, 'The sample project teaches by doing', async () => {
        await openProject(session, SAMPLE_PROJECT)
        await openTab(session, 'Board')
        await hand.click(ui.button(`More actions for Drag me to In progress`))
        await hand.click(ui.menuitem('In progress'))
        await openTask(session, "Open me to see a task's details")
        await hand.press('Escape')
        await openTab(session, 'List')
        await openTab(session, 'Calendar')
        await openTab(session, 'Timeline')
      })
    }
    await attempt(context, 'Settings › Data shows where backups are', async () => {
      await openSettings(session, 'Data')
    })
  }
}

const aiSetup: Phase = {
  name: 'ai-setup',
  title: 'Setting up Nexus AI',
  skip: ({ session }) =>
    session.options.ai === 'off'
      ? 'AI is off for this run'
      : session.options.ai === 'live' &&
          !session.options.aiKey &&
          session.options.aiPreset !== 'ollama'
        ? 'live AI needs MONKEY_AI_KEY'
        : null,
  run: async (context) => {
    const { session, fakeAi } = context
    const { ui, hand, options } = session
    await openSettings(session, 'AI')
    await hand.click(ui.button(/^(Set up AI|Change)/, false))
    const dialog = ui.dialog(/^Set up Nexus AI/)
    await hand.expect(dialog.heading(/^Set up Nexus AI/, false), 8000)
    if (options.ai === 'fake' && fakeAi) {
      await hand.click(dialog.radio(/Other OpenAI-compatible server/, false))
      await hand.click(dialog.button('Next'))
      await hand.fill(dialog.label('Address'), fakeAi.url)
      await hand.click(dialog.button('Next'))
      const model = dialog.combobox('Model')
      await hand.expect(model, 15_000)
      await hand.fill(model, FAKE_AI_MODEL)
      await hand.press('Enter')
    } else {
      const preset = AI_PRESETS.find((entry) => entry.id === options.aiPreset)
      if (!preset) throw new Error(`No AI preset ${options.aiPreset}`)
      await hand.click(dialog.radio(new RegExp(`^${preset.label}`)))
      await hand.click(dialog.button('Next'))
      if (preset.needsKey)
        await hand.fill(dialog.label(/^API key/, false), options.aiKey, { secret: true })
      await hand.click(dialog.button('Next'))
      const model = dialog.combobox('Model')
      await hand.expect(model, 30_000)
      if (options.aiModel) {
        await hand.fill(model, options.aiModel)
        await hand.press('Enter')
      }
    }
    await hand.click(dialog.button('Next'))
    const works = await hand.sees(dialog.text(/It works/), 60_000)
    verify(
      context,
      works,
      'The AI setup test reaches the model',
      'The Test step did not say "It works" within a minute.'
    )
    await hand.click(dialog.button('Done'))
    await hand.expectGone(dialog.heading(/^Set up Nexus AI/, false), 10_000)
    const configured = await session.api(
      'read AI config',
      async () => {
        const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
        const result = await api.getConfig()
        return result.ok
          ? { model: result.value.ai.model, hasKey: result.value.ai.hasApiKey }
          : null
      },
      null
    )
    session.recorder.journal(
      `- AI configured: model ${configured?.model}, key saved: ${configured?.hasKey}`
    )
    await attempt(context, 'What Nexus AI sends is listed', async () => {
      const heading = ui.heading(/What Nexus AI sends/, false)
      await hand.expect(heading, 8000)
      await hand.scroll(heading, 600)
      await hand.wait('reading the privacy list', 800)
    })
  }
}

const agentsSetup: Phase = {
  name: 'agents-setup',
  title: 'Turning on AI agents',
  skip: ({ session }) => (session.options.agents === 'off' ? 'agents are off for this run' : null),
  run: async (context) => {
    const { session } = context
    const { ui, hand } = session
    await openSettings(session, 'Agents')
    const already = await hand.sees(ui.heading('Built-in agent'), 2000)
    if (already) {
      session.recorder.journal('- Agents were already on.')
      return
    }
    await hand.click(ui.switch('Use AI agents for software projects'))
    const dialog = ui.dialog('Turn on AI agents')
    await hand.expect(dialog.heading('Turn on AI agents'), 8000)
    await hand.click(dialog.button('Next'))
    await hand.expect(dialog.text('Git is installed'), 30_000)
    await hand.click(dialog.button('Next'))
    await hand.click(dialog.button('Next'))
    await hand.click(dialog.button('Turn on agents'))
    await hand.expect(ui.heading('Built-in agent'), 15_000)
    const harnessOn = (readConfig(session.options).harness as { enabled?: boolean } | undefined)
      ?.enabled
    verify(
      context,
      harnessOn === true,
      'Turning agents on is saved',
      `config harness.enabled is ${harnessOn}`
    )
  }
}

const createProject: Phase = {
  name: 'create-project',
  title: 'Creating the Pomodoro Desk project in a new folder',
  run: async (context) => {
    const { session, state } = context
    const { ui, hand, options } = session
    const existing = (await projects(session)).find((project) => project.name === PROJECT_NAME)
    if (existing) {
      state.projectId = existing.id
      state.projectPath = existing.path ?? undefined
      session.recorder.journal('- Pomodoro Desk already exists; using it.')
      return
    }
    await hand.click(ui.region('Projects').button('New project'))
    const wizard = ui.dialog('New project')
    await hand.expect(wizard.heading('New project'), 8000)
    await hand.click(wizard.radio('Blank'))
    await hand.click(wizard.button('Next'))
    await hand.click(wizard.radio('A new folder'))
    await hand.fill(wizard.label('Create it in'), options.projectsDir)
    await hand.fill(wizard.label('Folder name'), PROJECT_FOLDER)
    await hand.click(wizard.button('Next'))
    await hand.fill(wizard.label('Project name'), PROJECT_NAME)
    await attempt(context, 'Pick a project colour', () => hand.click(wizard.radio('Amber')))
    await hand.fill(
      wizard.label('Description'),
      'A tiny Windows focus timer. A test vehicle for Nexus: good enough to run is the bar.'
    )
    await hand.fill(wizard.label('Tags'), 'windows, dotnet, dummy')
    await hand.click(wizard.button('Next'))
    // Folder setup: Git, an initial commit, a README, and a .gitignore.
    const gitignore = wizard.combobox('.gitignore')
    const offered = await gitignore.locator
      .evaluate((element) =>
        Array.from((element as HTMLSelectElement).options).map((option) => option.text)
      )
      .catch(() => [] as string[])
    session.recorder.journal(`- .gitignore choices: ${offered.join(', ')}`)
    const dotnet = offered.find((text) => /\.NET|Visual Studio|C#/i.test(text))
    if (dotnet) {
      // A Windows app: keep bin/, obj/ and .vs/ out of Git from the first commit.
      await hand.select(gitignore, { label: dotnet })
    } else {
      friction(
        context,
        'feature',
        'S3',
        'New folder offers no .gitignore for .NET or Visual Studio projects',
        `The choices are ${offered.join(', ')}. A Windows app (C#/.NET) needs bin/, obj/ and .vs/ ignored, or agents' rescue commits and "git add -A" pick up build output.`
      )
    }
    await hand.click(wizard.button('Next'))
    await hand.expect(wizard.text('Nexus will create this folder and add the project:'), 8000)
    await hand.click(wizard.button('Create project'))
    const done = ui.dialog(PROJECT_NAME)
    await hand.expect(done.button('Open project'), 15_000)
    await hand.click(done.button('Open project'))
    await hand.expect(ui.heading(PROJECT_NAME), 10_000)
    const created = (await projects(session)).find((project) => project.name === PROJECT_NAME)
    verify(
      context,
      !!created,
      'The new project is listed',
      'No Pomodoro Desk project after the wizard.'
    )
    state.projectId = created?.id
    state.projectPath = created?.path ?? undefined
    if (state.projectPath) {
      const folder = state.projectPath
      verify(
        context,
        fs.existsSync(path.join(folder, '.git')),
        'The new folder is a Git repository',
        folder
      )
      verify(
        context,
        fs.existsSync(path.join(folder, 'README.md')),
        'The new folder has a README',
        folder,
        'S3'
      )
    }
  }
}

const brief: Phase = {
  name: 'brief',
  title: 'Writing the design brief in the Library',
  needs: ['create-project'],
  run: async (context) => {
    const { session } = context
    const { ui, hand } = session
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Library')
    await hand.click(ui.region('Library items').button('Add'))
    await hand.click(ui.menuitem('New design brief'))
    const editor = ui.dialog('New design brief')
    await hand.fill(editor.label('Title'), 'Pomodoro Desk — design brief')
    await hand.fill(editor.label('Text, in Markdown'), readBrief())
    await hand.click(editor.button('Save'))
    await hand.wait('the brief saves', 800)
    await hand.press('Escape')
    await openTab(session, 'Overview')
    const shown = await hand.sees(ui.region('Project brief').text(/Pomodoro Desk/), 5000)
    verify(
      context,
      shown,
      'The Overview shows the new design brief',
      "After saving a design brief, the Overview's Project brief section does not show it.",
      'S3'
    )
  }
}

const plan: Phase = {
  name: 'plan',
  title: 'Planning by hand: the goal, five milestones, twelve tasks and their dependencies',
  needs: ['create-project'],
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    const projectId = state.projectId!
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Milestones')

    await hand.click(ui.region('Goals and milestones').button('Goal'))
    const goalDialog = ui.dialog('New goal')
    await hand.fill(goalDialog.label('Goal title'), GOAL.title)
    await hand.fill(goalDialog.label('Outcome'), GOAL.outcome)
    await hand.click(goalDialog.button('Create goal'))
    await hand.expectGone(goalDialog.heading('New goal'))

    for (const milestone of MILESTONES) {
      await attempt(context, `Create milestone ${milestone.name}`, async () => {
        await hand.click(ui.region('Goals and milestones').button('Milestone'))
        const dialog = ui.dialog('New milestone')
        await hand.fill(dialog.label('Milestone name'), milestone.name)
        await hand.fill(dialog.label('Outcome'), milestone.outcome)
        await hand.select(dialog.combobox('Goal'), { label: GOAL.title })
        await hand.fill(dialog.label('Due date'), day(milestone.dueInDays))
        await hand.click(dialog.button('Create milestone'))
        await hand.expectGone(dialog.heading('New milestone'))
      })
    }
    friction(
      context,
      'hard',
      'S4',
      'A new milestone cannot be given success criteria when it is created',
      'The New milestone dialog has a name, outcome, goal and due date. Success criteria, which the milestone review checks, have to be added afterwards.'
    )

    for (const task of TASKS) {
      await attempt(context, `Create task ${task.key}`, async () => {
        await hand.click(ui.button('New task'))
        const dialog = ui.dialog('New task')
        await hand.fill(dialog.label('Title'), task.title)
        await hand.fill(dialog.label('Description'), task.description)
        await hand.select(
          dialog.combobox('Status'),
          task.forAgent && task.dependsOn.length === 0
            ? 'ready'
            : task.forAgent
              ? 'ready'
              : 'backlog'
        )
        await hand.select(dialog.combobox('Priority'), task.priority)
        const milestone = MILESTONES.find((entry) => entry.key === task.milestone)
        if (milestone) await hand.select(dialog.combobox('Milestone'), { label: milestone.name })
        await hand.fill(dialog.label('Labels'), task.labels.join(', '))
        await hand.fill(dialog.label('Checklist'), task.checklist.join('\n'))
        await hand.click(dialog.button('Create task'))
        await hand.expectGone(dialog.heading('New task'))
      })
    }
    friction(
      context,
      'hard',
      'S3',
      'New task cannot set dependencies, assignee or dates',
      'Planning twelve tasks with a dependency chain means creating each one, then opening each again in its drawer to add what it waits on. A planner wants dependencies, due date and assignee in the New task dialog, or a bulk "plan" grid.'
    )

    const items = await workItems(session, projectId)
    for (const task of TASKS) {
      const item = items.find((entry) => entry.title === task.title)
      if (item) state.tasks[task.key] = item.id
    }
    verify(
      context,
      TASKS.every((task) => state.tasks[task.key]),
      'Every planned task was created',
      `Created ${Object.keys(state.tasks).length} of ${TASKS.length}.`
    )

    await openTab(session, 'Board')
    for (const task of TASKS.filter((entry) => entry.dependsOn.length > 0)) {
      await attempt(context, `Add dependencies to ${task.key}`, async () => {
        await openTask(session, task.title)
        const drawer = ui.dialog(task.title)
        for (const key of task.dependsOn) {
          const dependency = TASKS.find((entry) => entry.key === key)!
          const field = drawer.combobox('Add a dependency')
          await hand.fill(field, dependency.title.slice(0, 24))
          await hand.wait('the suggestions open', 300)
          await hand.press('Enter')
        }
        // The drawer saves as you go (R1.5): closing it is all that is left.
        await hand.click(drawer.button('Close', true))
        await hand.expectGone(drawer.heading(task.title), 8000)
      })
    }
    const after = await workItems(session, projectId)
    const chained = TASKS.filter((task) => task.dependsOn.length > 0).every((task) => {
      const item = after.find((entry) => entry.title === task.title)
      return item && task.dependsOn.every((key) => item.dependencyIds.includes(state.tasks[key]))
    })
    verify(
      context,
      chained,
      'Every dependency typed into a drawer was saved',
      JSON.stringify(after.map((i) => [i.title, i.dependencyIds.length]))
    )
    const waiting = await hand.sees(ui.text(/^Waiting on \d/), 5000)
    verify(
      context,
      waiting,
      'Cards say what they are waiting on',
      'No card on the Board says "Waiting on …" although several tasks have open dependencies.',
      'S3'
    )
  }
}

const aiPlan: Phase = {
  name: 'ai-plan',
  title: 'Planning with Nexus AI: break down, suggest, chat, summarise, draft a decision',
  needs: ['create-project'],
  skip: ({ session }) => (session.options.ai === 'off' ? 'AI is off for this run' : null),
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    const projectId = state.projectId!
    const before = (await workItems(session, projectId)).length
    await openProject(session, PROJECT_NAME)

    await attempt(context, 'Break the goal down with AI', async () => {
      await openTab(session, 'Milestones')
      await hand.click(ui.button('Break down with AI…'), { slowOk: true })
      const review = ui.dialog(/^Break down/)
      await hand.expect(review.checkbox('Add suggestion 1'), 90_000)
      // Keep the first two; the rest repeat tasks the plan already has.
      for (const index of [3, 4, 5, 6, 7, 8]) {
        const box = review.checkbox(`Add suggestion ${index}`)
        if (await hand.sees(box, 500)) await hand.click(box)
      }
      await hand.click(review.button(/^Add \d+ tasks?$/, false), { slowOk: true })
      await hand.expectGone(review.heading(/^Break down/, false), 15_000)
    })

    await attempt(context, 'Suggest tasks with AI from the Board', async () => {
      await openTab(session, 'Board')
      await hand.click(ui.region('Board').button('Suggest tasks…'), { slowOk: true })
      const review = ui.dialog('Review the suggested tasks')
      await hand.expect(review.heading('Review the suggested tasks'), 90_000)
      // One review for every AI draft (R1.3): untick what not to add.
      for (const index of [3, 4, 5]) {
        const box = review.checkbox(`Add suggestion ${index}`)
        if (await hand.sees(box, 500)) await hand.click(box)
      }
      await hand.click(review.button(/^Add \d+ tasks?$/, false), { slowOk: true })
      await hand.expectGone(review.heading('Review the suggested tasks'), 15_000)
    })

    await attempt(context, 'Ask the notes chat and add its proposal', async () => {
      await openTab(session, 'Overview')
      const chat = ui.region('Notes chat')
      if (await hand.sees(chat.button('New chat'), 2000)) await hand.click(chat.button('New chat'))
      const box = chat.role('textbox', /message|ask/i, false)
      await hand.fill(box, 'What should I do first, and is anything missing from the plan?')
      await hand.press('Control+Enter')
      const proposal = chat.button(/^Add/, false)
      const replied = await hand.sees(proposal, 90_000)
      verify(
        context,
        replied,
        'The notes chat answers with a proposal card',
        'No Add button appeared after asking the notes chat.',
        'S3'
      )
      if (replied) await hand.click(proposal)
    })

    await attempt(context, 'Write an AI summary', async () => {
      const summary = ui.region('AI summary')
      await hand.click(summary.button(/^(Write a summary|Refresh|Write again)/, false), {
        slowOk: true
      })
      await hand.wait('the summary is written', 2000)
    })

    await attempt(context, 'Draft a decision with AI and save it', async () => {
      await openTab(session, 'Decisions')
      await hand.click(ui.button('Draft with AI…'), { slowOk: true })
      const review = ui.dialog('Review the drafted decision')
      await hand.expect(review.button('Save decision'), 90_000)
      await hand.click(review.button('Save decision'))
      await hand.expectGone(review.heading('Review the drafted decision'), 10_000)
    })

    const after = (await workItems(session, projectId)).length
    verify(
      context,
      after > before,
      'Accepted AI suggestions became tasks',
      `Tasks before ${before}, after ${after}.`
    )
  }
}

const organise: Phase = {
  name: 'organise',
  title:
    'Day-to-day work: board, filters, views, quick add, the drawer, list, calendar, timeline, search',
  needs: ['plan'],
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    const projectId = state.projectId!
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Board')
    const human = TASKS.filter((task) => !task.forAgent)

    await attempt(context, 'Move a task to Ready from its card menu', async () => {
      await hand.click(ui.button(`More actions for ${human[0].title}`))
      await hand.click(ui.menuitem('Ready'))
    })
    await attempt(context, 'Drag a card to In progress', async () => {
      const card = ui.css(`article:has-text("${human[1].title}")`, `card "${human[1].title}"`)
      const column = ui.region('In progress')
      await hand.drag(card, { locator: column.locator, description: 'column "In progress"' })
    })
    await attempt(context, 'Filter by priority and clear it', async () => {
      await hand.click(ui.button('Add filter'))
      await hand.click(ui.dialog('Add filter').button('Priority'))
      await hand.click(ui.dialog('Edit filter: Priority').button('Done'))
      await hand.click(ui.button('Clear', true))
    })
    await attempt(context, 'Group the board by milestone and back', async () => {
      await hand.click(ui.button('View options'))
      await hand.select(ui.dialog('View options').label('Group by'), 'milestone')
      await hand.press('Escape')
      await hand.expect(ui.role('region', 'Swimlane: Skeleton builds'), 5000)
      await hand.click(ui.button('View options'))
      await hand.select(ui.dialog('View options').label('Group by'), 'none')
      await hand.press('Escape')
    })
    await attempt(context, 'Save the current view', async () => {
      await hand.click(ui.button(/^Views:/, false))
      await hand.click(ui.menuitem('Save view…'))
      await hand.fill(ui.label('Name'), 'Everything for 1.0')
      await hand.click(ui.button('Save'))
    })
    await attempt(context, 'Quick add a task with shortcuts in the text', async () => {
      await hand.press('Control+N')
      await hand.type('Order tomato stickers tomorrow #design !low')
      await hand.press('Enter')
      await hand.wait('the quick-added task lands', 800)
      const items = await workItems(session, projectId)
      const added = items.find((item) => item.title.startsWith('Order tomato stickers'))
      verify(
        context,
        !!added,
        'Quick add creates the task in the current project',
        'No "Order tomato stickers" task after Quick add.'
      )
      verify(
        context,
        !!added && added.labels.includes('design'),
        'Quick add reads #label',
        JSON.stringify(added),
        'S3'
      )
      verify(
        context,
        !!added?.targetDate,
        'Quick add reads "tomorrow" as a due date',
        JSON.stringify(added),
        'S3'
      )
    })
    await attempt(context, 'Work a task in its drawer: assign, date, tick, comment', async () => {
      await openTask(session, human[0].title)
      const drawer = ui.dialog(human[0].title)
      await hand.click(drawer.button('Assign to me'))
      await hand.fill(drawer.label('Due date'), day(5))
      await hand.click(drawer.role('checkbox', /^Done: /, false))
      await hand.fill(
        drawer.label('Comment'),
        'Looked at three icon packs; the tomato one is MIT licensed.'
      )
      await hand.press('Control+Enter')
      // The drawer saves as you go (R1.5): closing it is all that is left.
      await hand.click(drawer.button('Close', true))
      await hand.expectGone(drawer.heading(human[0].title), 8000)
      const item = (await workItems(session, projectId)).find(
        (entry) => entry.title === human[0].title
      )
      verify(
        context,
        item?.targetDate === day(5),
        'The drawer saves the due date',
        JSON.stringify(item)
      )
    })
    await attempt(context, 'List: group by milestone', async () => {
      await openTab(session, 'List')
      await hand.click(ui.button('View options'))
      await hand.select(ui.dialog('View options').label('Group by'), 'milestone')
      await hand.press('Escape')
    })
    await attempt(context, 'Calendar: today and the next month', async () => {
      await openTab(session, 'Calendar')
      await hand.press('t')
      await hand.click(ui.button(/^Next/, false))
    })
    await attempt(context, 'Timeline: week and month zoom', async () => {
      await openTab(session, 'Timeline')
      const zoom = ui.within(
        session.page.getByRole('radiogroup', { name: 'Timeline zoom' }),
        'the zoom'
      )
      await hand.click(zoom.radio('Week'))
      await hand.click(zoom.radio('Month'))
    })
    await attempt(context, 'Search for a word across the project', async () => {
      await hand.press('Control+K')
      await hand.type('timer')
      await hand.wait('results appear', 800)
      const all = await hand.sees(ui.text(/See all results/), 3000)
      if (all) {
        await hand.click(ui.text(/See all results/))
        await hand.expect(ui.heading(/Search/, false), 5000)
      } else {
        await hand.press('Escape')
      }
    })
  }
}

const decisions: Phase = {
  name: 'decisions',
  title: 'Recording a decision by hand',
  needs: ['plan'],
  run: async (context) => {
    const { session } = context
    const { ui, hand } = session
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Decisions')
    await hand.click(ui.button('New decision'))
    const dialog = ui.dialog('New decision')
    await hand.fill(dialog.label('Title'), 'Default durations are 25, 5 and 15 minutes')
    await hand.fill(
      dialog.label('Context'),
      'People expect the classic Pomodoro timings out of the box.'
    )
    await hand.fill(
      dialog.label('Decision'),
      'Ship 25/5/15 with a long break after every fourth focus period; all four are editable.'
    )
    await hand.fill(dialog.label('Alternatives'), '50/10 blocks; no long break.')
    await hand.fill(
      dialog.label('Consequences'),
      'Matches what most people know; settings cover the rest.'
    )
    await attempt(context, 'Link the decision to its task', () =>
      hand.click(dialog.checkbox(TASKS.find((task) => task.key === 'T6')!.title))
    )
    await hand.click(dialog.button('Save decision'))
    await hand.expect(ui.text('Default durations are 25, 5 and 15 minutes'), 8000)
  }
}

const projectSettings: Phase = {
  name: 'project-settings',
  title: 'Project settings: conventions for agents, workspace setup, estimates',
  needs: ['create-project'],
  run: async (context) => {
    const { session } = context
    const { ui, hand, options } = session
    await openProject(session, PROJECT_NAME)
    await hand.click(ui.button('More project actions'))
    await hand.click(ui.menuitem('Project settings…'))
    const dialog = ui.dialog(`${PROJECT_NAME} settings`)
    await hand.expect(dialog.label('Project name'), 15_000)
    const inside = { recover: false }
    await attempt(
      context,
      'Count estimates in hours',
      () =>
        hand.click(
          ui
            .within(dialog.locator.getByRole('radiogroup', { name: 'Estimate in' }), 'Estimate in')
            .radio('Hours')
        ),
      'S3',
      inside
    )
    if (options.agents !== 'off') {
      await attempt(
        context,
        'Write the agent conventions',
        async () => {
          await hand.fill(dialog.label('Conventions (Markdown)'), conventionsText())
          await hand.press('Tab')
          await hand.wait('the conventions save on leaving the field', 600)
        },
        'S3',
        inside
      )
      await attempt(
        context,
        'Leave workspace setup on Automatic and read what it detects',
        async () => {
          await hand.click(
            ui
              .within(
                dialog.locator.getByRole('radiogroup', { name: 'Workspace setup' }),
                'Workspace setup'
              )
              .radio('Automatic')
          )
          // Before the first task creates the solution there is nothing to
          // restore; afterwards each new workspace runs dotnet restore.
          const preview = dialog.text(/^(Runs .+|No lockfile.+)$/)
          if (await hand.sees(preview, 3000)) {
            session.recorder.journal(`- Workspace setup says: ${await preview.locator.innerText()}`)
          }
        }
      )
    }
    await hand.click(dialog.button('Close'))
    if (options.agents !== 'off') {
      const saved = await session.api(
        'read the project conventions',
        async (name: string) => {
          const api = (globalThis as unknown as { nexusAPI: NexusAPI }).nexusAPI
          const result = await api.getProjects()
          if (!result.ok) return null
          const project = result.value.find((entry) => entry.name === name) as unknown as {
            agentConventions?: string
          }
          return project?.agentConventions ?? null
        },
        PROJECT_NAME
      )
      verify(
        context,
        !!saved && saved.includes('Nexus friction'),
        'The conventions are saved',
        `Saved conventions: ${String(saved).slice(0, 120)}`
      )
    }
  }
}

/** Queues a task for agents from its Board card. */
async function queueFromBoard(session: Session, title: string): Promise<void> {
  const { ui, hand } = session
  await hand.click(ui.button(`More actions for ${title}`))
  await hand.click(ui.menuitem('Queue for agent'))
}

/**
 * Opens the review of the finished run for `title` from the Agents tab, and
 * returns the review dialog: a person waits for it to open and acts in it,
 * never on the identical buttons in the list behind it.
 */
async function openReview(session: Session, title: string): Promise<Ui> {
  const { ui, hand } = session
  await openTab(session, 'Agents')
  const waiting = session.page.getByRole('list', { name: 'Runs waiting for review' })
  const row = ui.within(
    waiting.getByRole('listitem').filter({ hasText: title }).first(),
    `the run for "${title}"`
  )
  await hand.click(row.button('Review…'))
  const review = ui.within(
    session.page.getByRole('dialog').filter({ hasText: title }).last(),
    `the review of "${title}"`
  )
  await hand.expect(review.button(/^(Accept changes|Accept with no changes)$/, false), 15_000)
  return review
}

async function simulatedRun(
  context: PhaseContext,
  agent: SimAgent,
  task: SimTask,
  plan: {
    question?: string
    blocker?: { description: string; options: string[] }
    noChange?: boolean
    files?: { path: string; content: string }[]
  }
): Promise<void> {
  const { session } = context
  await agent.help()
  await agent.start(`Simulated agent: ${task.title}`, 'The monkey playing an external coding agent')
  const setup = await agent.waitForSetup()
  session.recorder.journal(`- ${agent.name}: workspace setup ${setup}`)
  await agent.claim(task.id)
  if (plan.question) {
    const asked = await agent.ask(plan.question)
    const answered = await answerQuestion(context, plan.question)
    const answer = answered ? await agent.waitForAnswer(asked.id, 60_000) : null
    verify(
      context,
      answer !== null,
      'An answer typed in Nexus reaches the agent',
      `Asked: ${plan.question}`
    )
  }
  if (plan.blocker) {
    await agent.blocker(task.id, plan.blocker.description, plan.blocker.options)
  }
  if (plan.noChange) {
    await agent.complete(
      task.id,
      [],
      'Nothing to change: the tests this task asks for already exist and pass.'
    )
    return
  }
  const files = plan.files ?? simulatedFiles(task)
  const changed = agent.commitFiles(files, `${task.title}\n\nSimulated by the Nexus monkey.`)
  await agent.complete(task.id, changed, `Did "${task.title}" (simulated). Nexus friction: none`)
}

/** Answers the open agent question through the window. */
async function answerQuestion(context: PhaseContext, question: string): Promise<boolean> {
  const { session } = context
  const { ui, hand } = session
  return attempt(context, 'Answer an agent question in Nexus', async () => {
    await openTab(session, 'Agents')
    await hand.expect(ui.text(question.slice(0, 40)), 15_000)
    await hand.fill(
      ui.label(/^(Your answer|Answer for)/, false),
      'Yes: keep the remaining time while minimised.'
    )
    await hand.click(ui.button('Answer'))
  })
}

const agentsRun: Phase = {
  name: 'agents-run',
  title: 'Agents build the app: queue, run, ask, block, review, accept, reject, discard',
  needs: ['plan', 'agents-setup'],
  skip: ({ session }) => (session.options.agents === 'off' ? 'agents are off for this run' : null),
  run: async (context) => {
    const { session, state } = context
    const { ui, hand, options } = session
    const projectId = state.projectId!
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Board')
    const title = (key: string) => TASKS.find((task) => task.key === key)!.title

    if (options.agents === 'simulated') {
      const config = readConfig(options)
      const port = (config.harness as { port?: number } | undefined)?.port ?? 8934
      const project = (
        config.projects as { id: string; harnessToken?: string }[] | undefined
      )?.find((entry) => entry.id === projectId)
      if (!project?.harnessToken)
        throw new Error('The project has no shared agent token in config.json')
      const base = `http://127.0.0.1:${port}/harness/${projectId}`
      const pending = async (key: string): Promise<SimTask> => {
        const agent = new SimAgent(base, project.harnessToken!, session.recorder, 'probe')
        const tasks = await agent.tasks()
        const task = tasks.find((entry) => entry.title === title(key) && entry.status === 'pending')
        if (!task) throw new Error(`"${title(key)}" is not waiting in the agent queue`)
        return task
      }

      // T1: the happy path. Queue from the Board, an agent does it, accept.
      await attempt(context, 'T1: queue, agent works, accept', async () => {
        await queueFromBoard(session, title('T1'))
        const agent = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent A')
        await simulatedRun(context, agent, await pending('T1'), {})
        const review = await openReview(session, title('T1'))
        await hand.click(review.button('View changes'))
        await hand.expect(review.text(/PomodoroDesk\.Core\.csproj/), 10_000)
        await hand.click(review.button('Accept changes'))
        await hand.wait('the merge lands', 1500)
        const item = (await workItems(session, projectId)).find(
          (entry) => entry.title === title('T1')
        )
        verify(
          context,
          item?.status === 'done',
          'Accepting an agent run marks its task done',
          `T1 is ${item?.status}`
        )
        state.merged.push('T1')
      })

      // T2: the agent asks a question; the human answers; then the work is rejected and redone.
      await attempt(
        context,
        'T2: question, answer, reject back to the queue, redo, accept',
        async () => {
          await openTab(session, 'Board')
          await queueFromBoard(session, title('T2'))
          await queueFromBoard(session, title('T3'))
          const first = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent B')
          await simulatedRun(context, first, await pending('T2'), {
            question: 'Should Pause keep the remaining time when the window is minimised?'
          })
          const rejected = await openReview(session, title('T2'))
          await hand.click(rejected.button('Reject…'))
          await hand.fill(
            rejected.label('Why is this being rejected?'),
            'The long break after the fourth focus period is missing.'
          )
          await hand.click(rejected.radio(/^Back in the queue/))
          await hand.click(rejected.button('Reject and discard changes'))
          await hand.wait('the task goes back to the queue', 1500)
          const again = await pending('T2')
          verify(
            context,
            !!again.details && again.details.includes('long break'),
            'A rejected task carries the reason to the next agent',
            `Task details: ${String(again.details).slice(0, 200)}`
          )
          const second = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent C')
          await simulatedRun(context, second, again, {})
          const redone = await openReview(session, title('T2'))
          await hand.click(redone.button('Accept changes'))
          await hand.wait('the merge lands', 1500)
          state.merged.push('T2')
        }
      )

      // T3: the agent reports a blocker, the human resolves it, the run needed no change.
      await attempt(
        context,
        'T3: blocker reported and resolved; a run with no changes',
        async () => {
          const agent = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent D')
          await simulatedRun(context, agent, await pending('T3'), {
            blocker: {
              description: 'The tests for pause and resume already exist from T2. Keep this task?',
              options: ['Close it', 'Add edge cases']
            },
            noChange: true
          })
          await openTab(session, 'Overview')
          // The agent offered two ways out; a person picks one.
          const choice = ui.region('Blockers').button('Close it')
          const shownAt = Date.now()
          if (await hand.sees(choice, 20_000)) {
            const waited = Date.now() - shownAt
            if (waited > 3000) {
              friction(
                context,
                'improve',
                'S4',
                'A reported blocker reaches the Overview late',
                `The blocker the agent reported took ${Math.round(waited / 1000)} s to appear on the Overview: the Blockers panel polls every 15 s instead of updating when a blocker is reported.`
              )
            }
            await hand.click(choice)
          } else {
            friction(
              context,
              'hard',
              'S3',
              'A reported blocker is hard to find',
              'After an agent reported a blocker, the Overview showed no Blockers panel within 20 s.'
            )
          }
          const review = await openReview(session, title('T3'))
          await hand.click(review.button('Accept with no changes'))
          await hand.wait('the run closes', 1000)
        }
      )

      // T4 and T6 (both after T2) change README.md: the second merge must conflict and leave the branch alone.
      await attempt(
        context,
        'T4 and T6: two runs touch the same file; the second conflicts and is discarded',
        async () => {
          await openTab(session, 'Board')
          await queueFromBoard(session, title('T4'))
          await queueFromBoard(session, title('T6'))
          const left = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent E')
          const right = new SimAgent(base, project.harnessToken!, session.recorder, 'Agent F')
          await simulatedRun(context, left, await pending('T4'), {
            files: [{ path: 'README.md', content: '# Pomodoro Desk\n\nThe window is built.\n' }]
          })
          await simulatedRun(context, right, await pending('T6'), {
            files: [
              { path: 'README.md', content: '# Pomodoro Desk\n\nSettings live in settings.json.\n' }
            ]
          })
          const first = await openReview(session, title('T4'))
          await hand.click(first.button('Accept changes'))
          await hand.wait('the first merge lands', 1500)
          const second = await openReview(session, title('T6'))
          // The refusal is the point here: its message stays on screen until
          // the run is discarded, and is expected all that time.
          await session.expectErrors(async () => {
            await hand.click(second.button('Accept changes'))
            await hand.wait('the second merge is refused', 2000)
            const conflict = await hand.sees(ui.text(/conflict/i), 5000)
            verify(
              context,
              conflict,
              'A conflicting merge says it conflicted',
              'Accepting the second README change showed nothing about a conflict.'
            )
            await hand.click(second.button('Discard changes'))
            const confirm = ui.dialog(/^Discard the changes/)
            if (await hand.sees(confirm.button('Discard changes'), 3000))
              await hand.click(confirm.button('Discard changes'))
            await hand.wait('the workspace is freed', 1500)
          })
        }
      )

      const final = await harness(session, projectId)
      verify(
        context,
        final.review.length === 0,
        'No finished run is left waiting for review',
        JSON.stringify(final.review),
        'S3'
      )
      verify(
        context,
        final.active.length === 0,
        'No agent session is left open',
        JSON.stringify(final.active),
        'S2'
      )
      return
    }

    // Embedded or external agents do the real work. The monkey queues the first
    // milestone's tasks, lets agents run, and reviews each finished run.
    if (options.agents === 'embedded') {
      await attempt(context, 'Run queued tasks automatically, two at a time', async () => {
        await hand.click(ui.button('More project actions'))
        await hand.click(ui.menuitem('Project settings…'))
        const dialog = ui.dialog(`${PROJECT_NAME} settings`)
        await hand.click(dialog.label('Run queued tasks automatically'))
        await hand.click(dialog.button('Close'))
      })
    }
    for (const key of ['T1', 'T2', 'T3', 'T4']) {
      await attempt(context, `Queue ${key}`, () => queueFromBoard(session, title(key)))
    }
    if (options.agents === 'external') {
      session.recorder.journal(
        '- Waiting for an external agent. Start one from the Agents tab (Start this task, or Copy prompt and token), give it docs/e2e-run/external-agent.md, and let it work.'
      )
    }
    const deadline = Date.now() + options.minutes * 60_000
    const reviewed = new Set<string>()
    while (Date.now() < deadline && reviewed.size < 4) {
      const ready = await waitUntil(
        session,
        'an agent run waits for review',
        Math.max(1, (deadline - Date.now()) / 60_000),
        async () => {
          const state = await harness(session, projectId)
          return (
            state.review.some((run) => !reviewed.has(run.id)) ||
            state.questions.some((q) => q.status === 'pending')
          )
        }
      )
      if (!ready) break
      const current = await harness(session, projectId)
      const question = current.questions.find((q) => q.status === 'pending')
      if (question) {
        await answerQuestion(context, question.question)
        continue
      }
      const run = current.review.find((entry) => !reviewed.has(entry.id))!
      reviewed.add(run.id)
      const task = current.queue.find((entry) => entry.id === run.taskId)
      await attempt(context, `Review "${run.title}"`, async () => {
        const review = await openReview(session, task?.title ?? run.title)
        if (await hand.sees(review.button('View changes'), 2000))
          await hand.click(review.button('View changes'))
        await hand.wait('reading the changes and the report', 2000)
        if (await hand.sees(review.button('Accept changes'), 1000))
          await hand.click(review.button('Accept changes'))
        else await hand.click(review.button('Accept with no changes'))
        await hand.wait('the merge lands', 2000)
      })
    }
    session.recorder.journal(`- Reviewed ${reviewed.size} agent run(s).`)
  }
}

const milestones: Phase = {
  name: 'milestones',
  title: 'Milestone review: is "Skeleton builds" ready to close?',
  needs: ['plan'],
  run: async (context) => {
    const { session, state } = context
    const { ui, hand, options } = session
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Milestones')
    const card = ui.within(
      session.page.locator('article, section, li').filter({ hasText: 'Skeleton builds' }).first(),
      'the "Skeleton builds" card'
    )
    if (options.ai !== 'off') {
      await attempt(context, 'Review the milestone with AI', async () => {
        await hand.click(card.button(/^(Review with AI|Review again)$/, false), { slowOk: true })
        await hand.wait('the review is written', 3000)
      })
    }
    const t1Done = state.merged.includes('T1')
    const ready = await hand.sees(card.text(/Ready to close/), 3000)
    verify(
      context,
      ready === t1Done,
      'The milestone says "Ready to close" exactly when its work is done',
      `T1 accepted: ${t1Done}; the card ${ready ? 'says' : 'does not say'} Ready to close.`
    )
    if (ready) {
      await attempt(context, 'Close the finished milestone', async () => {
        await hand.click(card.button('Mark complete'))
        await hand.wait('the milestone completes', 1000)
      })
    }
  }
}

const reportsAndExport: Phase = {
  name: 'export',
  title: 'Reports and sharing: overview charts, PDF, export, CSV, template',
  needs: ['plan'],
  run: async (context) => {
    const { session } = context
    const { ui, hand, options } = session
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Overview')
    await attempt(context, 'Read the charts as tables', async () => {
      await hand.scroll(null, 900)
      const table = ui.button(/as a table|Show table/i, false)
      if (await hand.sees(table, 3000)) await hand.click(table)
    })
    await attempt(context, 'Export the whole project', async () => {
      await hand.click(ui.button('More project actions'))
      await hand.click(ui.menuitem('Export project…'))
      const dialog = ui.dialog(`Export ${PROJECT_NAME}`)
      await hand.click(dialog.button('Choose where…'))
      await hand.wait('the file is written', 2000)
    })
    await attempt(context, 'Export all tasks to CSV', async () => {
      await hand.click(ui.button('More project actions'))
      await hand.click(ui.menuitem('Export all tasks'))
      await hand.wait('the CSV is written', 1500)
    })
    await attempt(context, 'Save the project as a template', async () => {
      await hand.click(ui.button('More project actions'))
      await hand.click(ui.menuitem('Save as template…'))
      const dialog = ui.dialog(/^Save Pomodoro Desk as a template/)
      await hand.fill(dialog.label('Template name'), 'Small Windows app')
      await hand.click(dialog.button('Save template'))
      await hand.wait('the template saves', 800)
    })
    const files = fs.existsSync(exportsDir(options)) ? fs.readdirSync(exportsDir(options)) : []
    session.recorder.journal(`- Exported files: ${files.join(', ') || 'none'}`)
    verify(
      context,
      files.some((file) => /\.csv$/i.test(file)),
      'Export all tasks writes a CSV',
      `Files: ${files.join(', ')}`,
      'S3'
    )
    verify(
      context,
      files.some((file) => !/\.csv$/i.test(file)),
      'Export project writes a project file',
      `Files: ${files.join(', ')}`,
      'S3'
    )
  }
}

const importBack: Phase = {
  name: 'import',
  title: 'Importing the exported project into a new one, then undoing it',
  needs: ['export'],
  run: async (context) => {
    const { session } = context
    const { ui, hand, options } = session
    const exported = fs
      .readdirSync(exportsDir(options))
      .filter((file) => !/\.(csv|pdf)$/i.test(file))
      .map((file) => path.join(exportsDir(options), file))
    if (!exported.length) throw new Error('There is no exported project file to import')
    await queueOpenFile(session.app, [exported[exported.length - 1]])
    await hand.click(ui.region('Projects').button('New project'))
    const wizard = ui.dialog('New project')
    await hand.click(wizard.radio('Import into a new project'))
    await hand.click(wizard.button('Next'))
    const importer = ui.dialog('Import')
    // An export is one file (<name>.nexus-project, D29); a person picks it as one.
    await hand.click(importer.button('Choose a file…'))
    await hand.wait('the file is read', 1000)
    for (let step = 0; step < 4; step += 1) {
      // "Import 3 tasks" for a spreadsheet, "Import project" for a project export.
      const finish = importer.button(/^Import (\d+|project)/, false)
      if (await hand.sees(finish, 1500)) {
        await hand.click(finish)
        break
      }
      await hand.click(importer.button('Next'))
    }
    await hand.wait('the import finishes', 2000)
    await attempt(context, 'Undo the import from the Inbox', async () => {
      await hand.click(ui.link(/^Inbox/, false))
      await hand.click(ui.button('Undo import'))
      await hand.wait('the import is undone', 1500)
    })
  }
}

const backupAndRestart: Phase = {
  name: 'restart',
  title: 'Backing up, restarting, and checking everything survived',
  needs: ['plan'],
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    const projectId = state.projectId!
    await openSettings(session, 'Data')
    await attempt(context, 'Back up now', async () => {
      await hand.click(ui.button('Back up now'))
      await hand.wait('the backup is written', 2000)
    })
    const before = await workItems(session, projectId)
    await session.restart('checking that everything survives a restart')
    const after = await workItems(session, projectId)
    verify(
      context,
      after.length === before.length,
      'Every task survives a restart',
      `Before ${before.length}, after ${after.length}.`,
      'S1'
    )
    const lost = before.filter((item) => {
      const again = after.find((entry) => entry.id === item.id)
      return (
        !again ||
        again.status !== item.status ||
        again.dependencyIds.length !== item.dependencyIds.length
      )
    })
    verify(
      context,
      lost.length === 0,
      'Task status and dependencies survive a restart',
      JSON.stringify(lost.map((item) => item.title)),
      'S1'
    )
    await openProject(session, PROJECT_NAME)
    await openTab(session, 'Decisions')
    const decision = await hand.sees(ui.text('Default durations are 25, 5 and 15 minutes'), 5000)
    verify(
      context,
      decision,
      'Decisions survive a restart',
      'The hand-written decision is gone after a restart.',
      'S1'
    )
  }
}

const cleanup: Phase = {
  name: 'cleanup',
  title: 'Removing the sample project with the removal wizard',
  run: async (context) => {
    const { session, state } = context
    const { ui, hand } = session
    if (!(await projects(session)).some((project) => project.name === SAMPLE_PROJECT)) return
    await hand.click(ui.region('Projects').link(SAMPLE_PROJECT), { button: 'right' })
    await hand.click(ui.menuitem(/^Remove/, false))
    const wizard = ui.dialog(/^Remove Welcome to Nexus/)
    for (let step = 0; step < 5; step += 1) {
      if (await hand.sees(wizard.label('Type the project name to confirm'), 1000)) break
      await hand.click(wizard.button('Next'))
    }
    await hand.fill(wizard.label('Type the project name to confirm'), SAMPLE_PROJECT)
    await hand.click(wizard.button('Remove permanently'))
    await hand.wait('the project is removed', 2000)
    const left = (await projects(session)).some((project) => project.name === SAMPLE_PROJECT)
    verify(
      context,
      !left,
      'The removal wizard removes the project',
      'The sample project is still listed after removal.'
    )
    if (!left) state.sampleProjectId = undefined
  }
}

export const PHASES: Phase[] = [
  welcome,
  tour,
  aiSetup,
  agentsSetup,
  createProject,
  brief,
  plan,
  aiPlan,
  organise,
  decisions,
  projectSettings,
  agentsRun,
  milestones,
  reportsAndExport,
  importBack,
  backupAndRestart,
  cleanup
]

export async function runJourney(
  session: Session,
  { fakeAi }: { fakeAi: FakeAi | null }
): Promise<void> {
  await runPhases(PHASES, session, fakeAi)
}
