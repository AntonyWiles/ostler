import { useEffect, useRef, useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type { AskNexusAnswer, AskNexusProgress, AskSource } from '@shared/nexus-api'
import { citationNumber, linkCitations } from '@shared/ask-nexus'
import { useNexus } from '../../context/NexusContext'
import { Button, InlineAlert, Spinner, Switch, TextField } from '../../ui'
import { FileCode, Icon } from '../../ui/icons'
import { SEARCH_TYPES } from '../../views/search/search-results'
import { readSearchFiles, writeSearchFiles } from './ask-nexus-memory'
import './AskNexus.css'
import { t } from '@shared/i18n'

interface AskNexusPanelProps {
  /** The question to start with: what was typed in Search or the palette. */
  initialQuestion: string
  /** Opens a source; the provider navigates and closes the panel. */
  onOpenSource: (source: AskSource) => void
}

let askCounter = 0
const newAskId = () => `ask-${Date.now().toString(36)}-${(askCounter += 1)}`

/**
 * Ask Nexus's panel (N8.3a): the question, a progress line with Stop, and
 * the answer as sanitized Markdown with each [n] a link to its source, over a
 * numbered list of the sources. Asking again replaces the answer; nothing is
 * kept.
 */
export function AskNexusPanel({ initialQuestion, onOpenSource }: AskNexusPanelProps) {
  const { projects } = useNexus()
  const [question, setQuestion] = useState(initialQuestion)
  const [searchFiles, setSearchFiles] = useState(readSearchFiles)
  const [askId, setAskId] = useState<string | null>(null)
  const [progress, setProgress] = useState<AskNexusProgress | null>(null)
  const [answer, setAnswer] = useState<AskNexusAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stopped, setStopped] = useState(false)
  // The ask whose answer is wanted: a stopped or replaced ask's answer is dropped.
  const current = useRef<string | null>(null)

  useEffect(
    () =>
      window.nexusAPI.onAskNexusProgress((event) => {
        if (event.askId === current.current) setProgress(event)
      }),
    []
  )
  // Closing the panel mid-ask stops it.
  useEffect(
    () => () => {
      if (current.current) void window.nexusAPI.cancelAskNexus(current.current)
    },
    []
  )

  const ask = (event?: FormEvent) => {
    event?.preventDefault()
    const text = question.trim()
    if (!text || askId) return
    const id = newAskId()
    current.current = id
    setAskId(id)
    setProgress(null)
    setError(null)
    setStopped(false)
    setAnswer(null)
    void window.nexusAPI.askNexus(id, text, { searchFiles }).then((result) => {
      if (current.current !== id) return
      current.current = null
      setAskId(null)
      setProgress(null)
      if (result.ok) setAnswer(result.value)
      else setError(result.error)
    })
  }

  const stop = () => {
    if (!askId) return
    void window.nexusAPI.cancelAskNexus(askId)
    current.current = null
    setAskId(null)
    setProgress(null)
    setStopped(true)
  }

  const toggleFiles = (value: boolean) => {
    setSearchFiles(value)
    writeSearchFiles(value)
  }

  const progressText = !progress
    ? t('ai:askNexus.stageQueries')
    : progress.stage === 'queries'
      ? t('ai:askNexus.stageQueries')
      : progress.stage === 'searching'
        ? t('ai:askNexus.stageSearching', { count: progress.projectCount })
        : progress.stage === 'files'
          ? t('ai:askNexus.stageFiles', { count: progress.projectCount })
          : t('ai:askNexus.stageWriting')

  const sourceByNumber = new Map(answer?.sources.map((source) => [source.number, source]) ?? [])
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? ''

  return (
    <div className="ask-nexus">
      <form className="ask-nexus__form" onSubmit={ask}>
        <TextField
          label={t('ai:askNexus.question')}
          placeholder={t('ai:askNexus.placeholder')}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          className="ask-nexus__question"
          maxLength={2000}
          data-autofocus
        />
        <Button type="submit" variant="ai" disabled={!question.trim() || askId !== null}>
          {t('ai:askNexus.ask')}
        </Button>
      </form>
      <Switch
        label={t('ai:askNexus.searchFiles')}
        hint={t('ai:askNexus.searchFilesHint')}
        checked={searchFiles}
        disabled={askId !== null}
        onChange={(event) => toggleFiles(event.target.checked)}
      />

      {askId && (
        <div className="ask-nexus__progress">
          <Spinner size="sm" />
          <span role="status" className="ask-nexus__progress-text">
            {progressText}
          </span>
          <Button variant="secondary" size="sm" onClick={stop}>
            {t('ai:askNexus.stop')}
          </Button>
        </div>
      )}
      {stopped && <p className="ask-nexus__note">{t('ai:askNexus.stopped')}</p>}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {answer && (
        <section className="ask-nexus__answer" aria-label={t('ai:askNexus.answer')}>
          <div className="ask-nexus__markdown">
            <Markdown
              rehypePlugins={[rehypeSanitize]}
              components={{
                a: ({ href, children }) => {
                  const number = citationNumber(href)
                  const source = number === null ? undefined : sourceByNumber.get(number)
                  if (!source) return <>{children}</>
                  return (
                    <button
                      type="button"
                      className="ask-nexus__cite"
                      aria-label={t('ai:askNexus.openSource', {
                        number: source.number,
                        title: source.title
                      })}
                      onClick={() => onOpenSource(source)}
                    >
                      {children}
                    </button>
                  )
                }
              }}
            >
              {linkCitations(answer.answer)}
            </Markdown>
          </div>
          {answer.sourcesCut && (
            <InlineAlert tone="info">{t('ai:askNexus.sourcesCut')}</InlineAlert>
          )}
          {answer.filesCutShort && (
            <InlineAlert tone="info">{t('ai:askNexus.filesCutShort')}</InlineAlert>
          )}
          <h3 className="ask-nexus__heading">{t('ai:askNexus.sources')}</h3>
          {answer.sources.length === 0 ? (
            <p className="ask-nexus__note">{t('ai:askNexus.noSources')}</p>
          ) : (
            <ol className="ask-nexus__sources">
              {answer.sources.map((source) => (
                <li key={source.number}>
                  <button
                    type="button"
                    className="ask-nexus__source"
                    onClick={() => onOpenSource(source)}
                  >
                    <span className="ask-nexus__number">{source.number}</span>
                    <Icon
                      icon={source.type === 'file' ? FileCode : SEARCH_TYPES[source.type].icon}
                      className="ask-nexus__icon"
                    />
                    <span className="ask-nexus__title">{sourceTitle(source)}</span>
                    <span className="ask-nexus__meta">
                      {source.type === 'file'
                        ? t('ai:askNexus.file')
                        : SEARCH_TYPES[source.type].label}
                      {' · '}
                      {projectName(source.projectId)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}

function sourceTitle(source: AskSource): string {
  if (source.type === 'file')
    return t('ai:askNexus.fileLines', {
      path: source.path ?? source.id,
      start: source.startLine ?? 1,
      end: source.endLine ?? source.startLine ?? 1
    })
  if (source.type === 'comment') return t('ai:askNexus.commentOn', { title: source.title })
  return source.title
}
