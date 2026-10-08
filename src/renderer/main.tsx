// First: sets the theme on <html> before anything renders (no flash).
import './ui/theme/bootstrap'
import { applyInitialLocale } from './i18n/LocaleProvider'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { parsePrintHash } from '@shared/print-route'
import { App } from './App'
import { lazyNamed } from './lib/lazy-named'
import './styles/global.css'
import { forwardRendererErrors } from './lib/report-renderer-errors'

forwardRendererErrors()

// Before anything renders: the language the window opened in (P11.1).
applyInitialLocale()

// Main's offscreen print window (P6.1) opens the same page on the print
// route: the view alone, without the app around it.
const printRoute = parsePrintHash(window.location.hash.slice(1))

// Only the print window needs the print page, so it loads only there.
const PrintPage = lazyNamed(() => import('./views/print/PrintPage'), 'PrintPage')

const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>
    {printRoute ? (
      <Suspense fallback={null}>
        <PrintPage route={printRoute} />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>
)
