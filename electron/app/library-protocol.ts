import { protocol } from 'electron'
import * as fs from 'fs'
import type { WatchedProject } from '@shared/nexus-api'
import type { LibraryService } from '../services/library-service'

// Library images reach the sandboxed renderer through this scheme. It must be
// registered before the app is ready; the handler is installed in whenReady.
// Not `standard`: standard schemes lowercase the host, which holds a project id.
const LIBRARY_SCHEME = 'nexus-library'
export function registerLibraryScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: LIBRARY_SCHEME, privileges: { secure: true, supportFetchAPI: true, stream: true } }
  ])
}

/** Installs the handler; called once the app is ready and the Library is open. */
export function installLibraryProtocol(
  getProject: (projectId: string) => WatchedProject,
  libraryService: LibraryService
): void {
  protocol.handle(LIBRARY_SCHEME, (request) =>
    handleLibraryRequest(request, getProject, libraryService)
  )
}

/**
 * `nexus-library://<projectId>/<itemId>/(file|thumb)`. The URL carries ids
 * only; the project must be registered, and LibraryService resolves the file.
 * Anything else is a 404.
 */
async function handleLibraryRequest(
  request: Request,
  getProject: (projectId: string) => WatchedProject,
  libraryService: LibraryService
): Promise<Response> {
  const notFound = () => new Response('Not found', { status: 404 })
  try {
    const rest = request.url.slice(`${LIBRARY_SCHEME}://`.length).split(/[?#]/)[0]
    const parts = rest
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part))
    if (parts.length !== 3) return notFound()
    const [projectId, itemId, which] = parts
    if (which !== 'file' && which !== 'thumb') return notFound()
    const project = getProject(projectId)
    const stored = libraryService.storedFile(project.id, itemId, which)
    if (!stored) return notFound()
    const bytes = await fs.promises.readFile(stored.path)
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': stored.mimeType,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  } catch {
    return notFound()
  }
}
