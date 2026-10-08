// First: sets the theme on <html> before anything renders (no flash).
import './ui/theme/bootstrap'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { parsePrintHash } from '@shared/print-route'
import { App } from './App'
import { PrintPage } from './views/print/PrintPage'
import './styles/global.css'
import { forwardRendererErrors } from './lib/report-renderer-errors'

forwardRendererErrors()

// Main's offscreen print window (P6.1) opens the same page on the print
// route: the view alone, without the app around it.
const printRoute = parsePrintHash(window.location.hash.slice(1))

const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>{printRoute ? <PrintPage route={printRoute} /> : <App />}</StrictMode>
)
