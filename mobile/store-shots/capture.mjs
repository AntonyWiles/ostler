// Takes the Google Play phone screenshots of Ostler for Android: serves the app's real screens
// through react-native-web (see vite.config.mjs), drives them in headless Chromium with demo
// data, and frames each one with a headline at 1080 x 1920 (9:16, as Play asks).
//
//   node mobile/store-shots/capture.mjs [output folder]
//
// The output folder defaults to "Ostler Play screenshots" in the user's Pictures folder, outside
// the repository. Raw (unframed) captures go to its raw/ subfolder. It also makes the store's
// 1024 x 500 feature graphic from two of the raw captures.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(process.argv[2] ?? path.join(os.homedir(), 'Pictures', 'Ostler Play screenshots'))
const rawDir = path.join(out, 'raw')
fs.mkdirSync(rawDir, { recursive: true })

// The phone's screen in CSS pixels (a 1080 x 2400 phone at 2.625 density, less its status and
// navigation bars), captured at 3x for sharp text once scaled into the frame.
const SCREEN = { width: 412, height: 820 }
const SCALE = 3

const FEATURED_TASK = 'Write the launch announcement'
const FEATURED_PROJECT = 'Website relaunch'

/** Each shot: its file name, headline, sub-line, theme, and the taps that reach the screen. */
const SHOTS = [
  {
    name: '01-projects',
    headline: 'Every project, in your pocket',
    sub: 'Your Ostler projects from the PC, with open and done counts at a glance',
    go: async () => {}
  },
  {
    name: '02-project-status',
    headline: 'See where a project stands',
    sub: 'Open, done, overdue and due soon, and how close the next milestone is',
    go: async (page) => {
      await page.getByText(FEATURED_PROJECT, { exact: true }).click()
    }
  },
  {
    name: '03-my-day',
    headline: 'Plan your day',
    sub: 'My Day gathers today’s tasks from every project in one list',
    go: async (page) => {
      await page.getByRole('tab', { name: 'My day' }).click()
    }
  },
  {
    name: '04-task-details',
    headline: 'Every detail of a task',
    sub: 'Status, owner, due date, notes and checklist on one screen',
    go: openFeaturedTask
  },
  {
    name: '05-change-status',
    headline: 'Update a task in a tap',
    sub: 'Move it along the board, reassign it or change its due date',
    go: async (page) => {
      await openFeaturedTask(page)
      await page.getByRole('button', { name: /^Status/ }).first().click()
    }
  },
  {
    name: '06-comments',
    headline: 'Talk it through',
    sub: 'Read and add comments, with who wrote each one and when',
    go: async (page) => {
      await openFeaturedTask(page)
      await page.getByText('Comments', { exact: true }).scrollIntoViewIfNeeded()
      await page.mouse.wheel(0, 2000)
    }
  },
  {
    name: '07-dark-mode',
    headline: 'Light or dark',
    sub: 'Follows your phone, or pick one in Settings',
    dark: true,
    go: async (page) => {
      await page.getByText('Q4 marketing plan', { exact: true }).click()
    }
  },
  {
    name: '08-sync',
    headline: 'Syncs through your own Google Drive',
    sub: 'Changes reach Ostler on your PC. No Ostler server holds your data',
    go: async (page) => {
      await page.getByLabel('Settings').first().click()
    }
  }
]

async function openFeaturedTask(page) {
  await page.getByText(FEATURED_PROJECT, { exact: true }).click()
  await page.getByText(FEATURED_TASK, { exact: true }).first().click()
}

const server = await createServer({ configFile: path.join(here, 'vite.config.mjs') })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const only = process.env.SHOT
let failed = false

try {
  for (const shot of SHOTS) {
    if (only && !shot.name.includes(only)) continue
    const context = await browser.newContext({
      viewport: SCREEN,
      deviceScaleFactor: SCALE,
      colorScheme: shot.dark ? 'dark' : 'light',
      locale: 'en-GB',
      hasTouch: true
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      // BackHandler is the phone's Back button, which a browser does not have.
      if (message.type() === 'error' && !message.text().includes('BackHandler')) errors.push(message.text())
    })
    await page.goto(url)
    await page.waitForFunction(() => window.ostlerReady || window.ostlerFailed, null, { timeout: 60_000 })
    const failure = await page.evaluate(() => window.ostlerFailed)
    if (failure) throw new Error(`harness failed: ${failure}`)
    try {
      await shot.go(page)
    } catch (error) {
      failed = true
      console.error(`${shot.name}: ${error.message.split('\n')[0]}`)
    }
    await page.waitForTimeout(400)
    const raw = path.join(rawDir, `${shot.name}.png`)
    await page.screenshot({ path: raw })
    // The status bar takes the colour of whatever the app draws at the top of the screen.
    const background = await page.evaluate(() => {
      let element = document.elementFromPoint(4, 4)
      while (element && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') {
        element = element.parentElement
      }
      return element ? getComputedStyle(element).backgroundColor : '#ffffff'
    })
    if (errors.length > 0) console.warn(`${shot.name}: ${errors.slice(0, 3).join(' | ')}`)
    await context.close()
    await frame(shot, raw, background)
    console.log(`${shot.name}.png`)
  }
  if (!only || 'feature-graphic'.includes(only)) {
    await featureGraphic()
    console.log('feature-graphic.png')
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(`Saved to ${out}`)
if (failed) process.exitCode = 1

/** Lays the raw capture into a phone outline under its headline, 1080 x 1920. */
async function frame(shot, raw, statusBarColor) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  const dark = shot.dark === true
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1080px; height: 1920px; overflow: hidden; font-family: Roboto, 'Segoe UI', system-ui, sans-serif;
      background: ${dark ? '#0f172a' : '#eef3fd'}; color: ${dark ? '#f1f5f9' : '#0f172a'};
      display: flex; flex-direction: column; align-items: center; }
    header { padding: 100px 70px 0; text-align: center; }
    h1 { font-size: 64px; line-height: 1.12; font-weight: 700; letter-spacing: -0.5px; }
    p { margin-top: 24px; font-size: 36px; line-height: 1.35; color: ${dark ? '#94a3b8' : '#475569'}; }
    .phone { margin-top: 64px; width: 700px; padding: 16px; border-radius: 56px; background: #0b0f17;
      box-shadow: 0 30px 80px rgba(15, 23, 42, 0.28)${dark ? ', 0 0 0 2px #334155' : ''}; }
    .screen { border-radius: 42px; overflow: hidden; background: ${statusBarColor}; }
    .status { height: 52px; display: flex; align-items: center; justify-content: space-between;
      padding: 0 34px; font-size: 22px; font-weight: 600; color: ${dark ? '#e5e7eb' : '#111827'}; }
    .icons { display: flex; gap: 12px; align-items: center; }
    .icons span { display: inline-block; background: currentColor; border-radius: 3px; }
    img { display: block; width: 100%; }
  </style></head><body>
    <header><h1>${shot.headline}</h1><p>${shot.sub}</p></header>
    <div class="phone"><div class="screen">
      <div class="status"><span>9:41</span><span class="icons">
        <span style="width:22px;height:15px;clip-path:polygon(0 100%,100% 0,100% 100%)"></span>
        <span style="width:28px;height:15px;border-radius:4px"></span></span></div>
      <img src="data:image/png;base64,${fs.readFileSync(raw).toString('base64')}">
    </div></div>
  </body></html>`)
  await page.waitForLoadState('load')
  await page.screenshot({ path: path.join(out, `${shot.name}.png`) })
  await page.close()
}

/** The store's feature graphic, 1024 x 500: name and promise on the left, two screens on the right. */
async function featureGraphic() {
  const image = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`
  const icon = image(path.join(here, '..', 'assets', 'icon.png'))
  const screen = (name) => image(path.join(rawDir, `${name}.png`))
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 } })
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1024px; height: 500px; overflow: hidden; position: relative;
      font-family: Roboto, 'Segoe UI', system-ui, sans-serif; color: #ffffff;
      background: linear-gradient(135deg, #3b1d8f 0%, #0e5a7a 100%); }
    .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px;
      display: flex; flex-direction: column; justify-content: center; }
    .brand { display: flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 700; }
    .brand img { width: 64px; height: 64px; border-radius: 14px; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3); }
    h1 { margin-top: 28px; font-size: 46px; line-height: 1.12; font-weight: 700; letter-spacing: -0.5px; }
    p { margin-top: 18px; font-size: 21px; line-height: 1.4; color: #dfe3fb; }
    .phone { position: absolute; width: 250px; padding: 8px; border-radius: 30px; background: #0b0f17;
      box-shadow: 0 24px 60px rgba(8, 20, 60, 0.45); }
    .phone img { display: block; width: 100%; border-radius: 23px; }
    .back { left: 560px; top: 74px; transform: rotate(-6deg); }
    .front { left: 716px; top: 44px; transform: rotate(4deg); }
  </style></head><body>
    <div class="text">
      <div class="brand"><img src="${icon}">Ostler</div>
      <h1>Your projects,<br>on your phone</h1>
      <p>Check where things stand and update tasks on the go. Syncs with Ostler on your PC through your own Google Drive.</p>
    </div>
    <div class="phone back"><img src="${screen('03-my-day')}"></div>
    <div class="phone front"><img src="${screen('02-project-status')}"></div>
  </body></html>`)
  await page.waitForLoadState('load')
  await page.screenshot({ path: path.join(out, 'feature-graphic.png') })
  await page.close()
}
