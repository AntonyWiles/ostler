/* global document, localStorage, setTimeout */
// The landing page's two behaviours: the theme switch, and the tour's view tabs.
// Every screenshot carries data-shot="<view>"; its picture is images/<view>-<theme>.png.

const root = document.documentElement
const toggle = document.getElementById('theme-toggle')

const captions = {
  board: 'Columns you can name, reorder and hide. Drag a card to move it on.',
  list: 'A dense, sortable list with grouping, filters and saved views.',
  timeline: 'Bars, dependencies and milestones on a timeline you can drag.',
  calendar: 'Tasks on their dates, beside the calendars you already use.',
  overview: 'Progress, reports and charts for the whole project at a glance.'
}

function paintShots() {
  const theme = root.dataset.theme
  for (const img of document.querySelectorAll('img[data-shot]')) {
    img.src = `images/${img.dataset.shot}-${theme}.png`
  }
  toggle.setAttribute(
    'aria-label',
    theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  )
}

toggle.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem('ostler-site-theme', root.dataset.theme)
  } catch {
    // Private windows may refuse storage; the switch still works for this visit.
  }
  paintShots()
})

const tabs = [...document.querySelectorAll('.tabs [role="tab"]')]
const panel = document.getElementById('tour-panel')
const tourImg = document.getElementById('tour-img')
const caption = document.getElementById('tour-caption')

function select(tab) {
  for (const other of tabs) {
    const on = other === tab
    other.setAttribute('aria-selected', String(on))
    other.tabIndex = on ? 0 : -1
  }
  const view = tab.dataset.view
  panel.setAttribute('aria-labelledby', tab.id)
  caption.textContent = captions[view]
  tourImg.classList.add('fading')
  setTimeout(() => {
    tourImg.dataset.shot = view
    tourImg.alt = `The ${tab.textContent} view`
    tourImg.src = `images/${view}-${root.dataset.theme}.png`
    tourImg.classList.remove('fading')
  }, 150)
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => select(tab))
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    const next = tabs[(index + step + tabs.length) % tabs.length]
    next.focus()
    select(next)
  })
})

paintShots()
