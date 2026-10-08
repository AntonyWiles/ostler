import type { PrintableView, PrintRequest, SavedViewConfig } from './nexus-api'

/**
 * The print route (P6.1): `/print/<projectId>/<view>?config=<json>`, in the
 * page's hash. Main builds it for its offscreen print window; the renderer
 * reads it and draws that view in full. One builder and one parser, so the
 * two cannot drift.
 */

export const PRINTABLE_VIEWS: readonly PrintableView[] = ['list', 'overview', 'timeline']

export function isPrintableView(value: unknown): value is PrintableView {
  return (PRINTABLE_VIEWS as readonly unknown[]).includes(value)
}

export function printHashPath(
  projectId: string,
  request: Pick<PrintRequest, 'view' | 'config'>
): string {
  if (!isPrintableView(request?.view)) throw new Error('Only List, Overview and Timeline print')
  const query = request.config
    ? `?config=${encodeURIComponent(JSON.stringify(request.config))}`
    : ''
  return `/print/${encodeURIComponent(projectId)}/${request.view}${query}`
}

export interface PrintRoute {
  projectId: string
  view: PrintableView
  config: SavedViewConfig | null
}

/** Reads a hash path (without the `#`); null when it is not the print route. */
export function parsePrintHash(hash: string): PrintRoute | null {
  const match = /^\/print\/([^/?]+)\/([a-z]+)(?:\?(.*))?$/.exec(hash)
  if (!match || !isPrintableView(match[2])) return null
  let config: SavedViewConfig | null = null
  const raw = new URLSearchParams(match[3] ?? '').get('config')
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object') config = parsed as SavedViewConfig
    } catch {
      config = null
    }
  }
  return { projectId: decodeURIComponent(match[1]), view: match[2], config }
}
