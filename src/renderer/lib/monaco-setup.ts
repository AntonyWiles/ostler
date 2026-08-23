// Points @monaco-editor/react at the monaco-editor package already bundled
// by Vite instead of fetching it from a CDN at runtime - the desktop app has
// no guarantee of network access, and Electron's CSP would block a CDN
// script anyway. No worker environment is configured: Monaco's own web
// workers (used for background language validation) are skipped, so syntax
// highlighting and editing work but there's no live diagnostics squiggle.
// Import this file once, before any <Editor> renders.
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'

loader.config({ monaco })
