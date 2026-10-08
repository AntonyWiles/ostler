// First: sets the theme on <html> before anything renders (no flash).
import './ui/theme/bootstrap'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/global.css'
import { forwardRendererErrors } from './lib/report-renderer-errors'

forwardRendererErrors()

// Every native dialog hands focus back afterwards (see refocusWindow); without
// this, inputs stop responding after any confirm() until the user alt-tabs.
for (const name of ['alert', 'confirm', 'prompt'] as const) {
  const native = window[name].bind(window) as (...args: unknown[]) => unknown
  ;(window as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    try {
      return native(...args)
    } finally {
      window.nexusAPI?.refocusWindow()
    }
  }
}

const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
