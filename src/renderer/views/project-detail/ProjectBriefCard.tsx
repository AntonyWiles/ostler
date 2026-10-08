import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { projectPath } from '../../navigation/paths'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import { formatDistanceToNow } from 'date-fns'
import type { LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { LIBRARY_MAX_ALWAYS_IMAGES } from '@shared/nexus-api'

/** Roughly the first eight lines of the brief: enough to recognise it, not to read it. */
const PREVIEW_LINES = 8

/**
 * The Overview's "Project brief" card: the primary brief from the Library,
 * and one line on what Nexus AI reads from the Library on every request.
 */
export function ProjectBriefCard({ projectId }: { projectId: string }) {
  const navigate = useNavigate()
  const [brief, setBrief] = useState<LibraryItem | null>(null)
  const [context, setContext] = useState<LibraryAiContextSummary | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const [briefs, summary] = await Promise.all([
      window.nexusAPI.listLibraryItems(projectId, { kind: 'brief' }),
      window.nexusAPI.getLibraryAiContextSummary(projectId)
    ])
    setBrief(briefs.ok ? (briefs.value.find((item) => item.isPrimaryBrief) ?? null) : null)
    setContext(summary.ok ? summary.value : null)
    setLoaded(true)
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId === projectId && update.field === 'library') void load()
      }),
    [projectId, load]
  )

  const openLibrary = (params: { item?: string; new?: string }) =>
    navigate(projectPath(projectId, 'library', params))

  const preview = brief ? brief.body.split('\n').slice(0, PREVIEW_LINES).join('\n') : ''

  return (
    <>
      <div className="nexus-project-detail-card nexus-project-brief-card">
        <div className="nexus-knowledge-toolbar">
          <div>
            <span className="nexus-project-task-kicker">Project brief</span>
            <h2>{brief ? brief.title : loaded ? 'No design brief yet' : 'Loading…'}</h2>
          </div>
          {brief ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => openLibrary({ item: brief.id })}
            >
              Open in Library
            </button>
          ) : (
            loaded && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openLibrary({ new: 'brief' })}
              >
                Write a design brief
              </button>
            )
          )}
        </div>
        {brief ? (
          <>
            <div className="nexus-project-brief-preview">
              <Markdown rehypePlugins={[rehypeSanitize]}>{preview}</Markdown>
            </div>
            <small>
              r{brief.revision} · updated {formatDistanceToNow(new Date(brief.updatedAt))} ago
            </small>
          </>
        ) : (
          loaded && (
            <p className="nexus-project-detail-empty">
              A brief says what the project is for, who it serves and how it should look. Nexus AI
              reads it whenever it plans work.
            </p>
          )
        )}
      </div>
      {context && (
        <p className="nexus-project-ai-context-line">
          Nexus AI context: {context.included.length} item{context.included.length === 1 ? '' : 's'}{' '}
          · {context.totalChars.toLocaleString()} of {context.budgetChars.toLocaleString()}{' '}
          characters · {context.imageCount} of {LIBRARY_MAX_ALWAYS_IMAGES} images
          {context.overBudget ? ' · over budget' : ''}
        </p>
      )}
    </>
  )
}
