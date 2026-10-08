import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { projectPath } from '../../navigation/paths'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import { formatDistanceToNow } from 'date-fns'
import type { LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { LIBRARY_MAX_ALWAYS_IMAGES } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { useFeatures } from '../../navigation/features'
import { Button, Card, EmptyState, Section, Skeleton } from '../../ui'
import { FileText } from '../../ui/icons'

/** Roughly the first eight lines of the brief: enough to recognise it, not to read it. */
const PREVIEW_LINES = 8

/**
 * The Overview's "Project brief" card: the primary brief from the Library,
 * and one line on what Nexus AI reads from the Library on every request.
 */
export function ProjectBriefCard({ projectId }: { projectId: string }) {
  const navigate = useNavigate()
  const features = useFeatures()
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
    <Section
      title="Project brief"
      actions={
        brief ? (
          <Button size="sm" variant="ghost" onClick={() => openLibrary({ item: brief.id })}>
            Open in Library
          </Button>
        ) : undefined
      }
    >
      {!loaded ? (
        <Skeleton lines={3} />
      ) : brief ? (
        <Card className="overview-brief">
          <h3 className="overview-brief__title">{brief.title}</h3>
          <div className="overview-brief__preview">
            <Markdown rehypePlugins={[rehypeSanitize]}>{preview}</Markdown>
          </div>
          <p className="overview-muted">
            Revision {brief.revision} · updated{' '}
            {formatDistanceToNow(new Date(brief.updatedAt), { addSuffix: true })}
          </p>
        </Card>
      ) : (
        <EmptyState
          headingLevel={3}
          icon={FileText}
          title="No project brief yet"
          description="A brief says what the project is for, who it serves and how it should look. Nexus AI reads it whenever it plans work."
          action={<Button onClick={() => openLibrary({ new: 'brief' })}>Write a brief</Button>}
        />
      )}
      {context && features.ai && (
        <p className="overview-muted">
          {BRAND.aiName} reads {plural(context.included.length, 'Library item')} on every request:{' '}
          {context.totalChars.toLocaleString()} of {context.budgetChars.toLocaleString()} characters
          and {context.imageCount} of {LIBRARY_MAX_ALWAYS_IMAGES} images
          {context.overBudget ? ', over budget' : ''}.
        </p>
      )}
    </Section>
  )
}
