import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { SearchEntityType, SearchResult } from '@shared/nexus-api'
import { SEARCH_ENTITY_TYPES } from '@shared/nexus-api'
import { useNexus } from '../../context/NexusContext'
import { EmptyState, InlineAlert, PageHeader, SearchField, Select, Skeleton } from '../../ui'
import { Icon, Search } from '../../ui/icons'
import { SEARCH_TYPES, Snippet, searchResultPath, snippetText } from './search-results'
import './SearchView.css'
import { PERF_MARKS } from '@shared/perf-marks'
import { markPerf, useRenderedMark } from '../../lib/perf-marks'

/** How long typing settles before searching. */
const SEARCH_DELAY_MS = 150

/**
 * Full search results (P5.7, `/search?q=`): every task, comment, decision,
 * milestone, goal and Library item whose words match, best first, with the
 * matching words marked. Filters by type and project. From the search box,
 * Down and Up move through the results and Enter opens one in place; the
 * address keeps the words, type and project, so Back returns here.
 */
export function SearchView() {
  const navigate = useNavigate()
  const { projects } = useNexus()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const typeParam = params.get('type')
  const type = SEARCH_ENTITY_TYPES.includes(typeParam as SearchEntityType)
    ? (typeParam as SearchEntityType)
    : null
  const projectParam = params.get('project')
  const projectId = projects.some((project) => project.id === projectParam) ? projectParam : null

  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const [shownFor, setShownFor] = useState('')
  useRenderedMark(PERF_MARKS.searchResultsShown, shownFor !== '', shownFor)
  const listId = useId()

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!query.trim()) {
      setResults([])
      setError(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      markPerf(PERF_MARKS.searchStarted, { key: query })
      void window.nexusAPI
        .search(query, {
          projectId: projectId ?? undefined,
          types: type ? [type] : undefined,
          limit: 100
        })
        .then((result) => {
          if (cancelled) return
          if (result.ok) {
            setResults(result.value)
            setError(null)
          } else {
            setResults([])
            setError(result.error)
          }
          setActiveIndex(0)
          setShownFor(query)
        })
    }, SEARCH_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, type, projectId])

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const open = (result: SearchResult) => navigate(searchResultPath(result))
  const list = results ?? []
  const projectOf = (id: string) => projects.find((project) => project.id === id)
  const optionId = (index: number) => `${listId}-result-${index}`

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (list.length ? (index + 1) % list.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => (list.length ? (index - 1 + list.length) % list.length : 0))
    } else if (event.key === 'Enter' && list[activeIndex]) {
      event.preventDefault()
      open(list[activeIndex])
    }
  }

  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' })
    // optionId is stable for the list.
  }, [activeIndex])

  return (
    <div className="nexus-search">
      <PageHeader
        title="Search"
        subtitle={
          query.trim() && results
            ? `${list.length === 100 ? 'The first 100' : list.length} ${list.length === 1 ? 'result' : 'results'}`
            : 'Tasks, comments, decisions, milestones, goals and the Library'
        }
      />
      <div className="nexus-search__content">
        <div className="nexus-search__controls">
          <SearchField
            ref={inputRef}
            label="Search for"
            placeholder="Search everything"
            className="nexus-search__field"
            value={query}
            role="combobox"
            aria-expanded={list.length > 0}
            aria-controls={listId}
            aria-activedescendant={list[activeIndex] ? optionId(activeIndex) : undefined}
            onChange={(event) => setParam('q', event.target.value)}
            onClear={() => setParam('q', null)}
            onKeyDown={onKeyDown}
          />
          <Select
            label="Type"
            hideLabel
            size="sm"
            value={type ?? ''}
            onChange={(event) => setParam('type', event.target.value || null)}
            options={[
              { value: '', label: 'Everything' },
              ...SEARCH_ENTITY_TYPES.map((entry) => ({
                value: entry,
                label: SEARCH_TYPES[entry].group
              }))
            ]}
          />
          <Select
            label="Project"
            hideLabel
            size="sm"
            value={projectId ?? ''}
            onChange={(event) => setParam('project', event.target.value || null)}
            options={[
              { value: '', label: 'All projects' },
              ...projects.map((project) => ({ value: project.id, label: project.name }))
            ]}
          />
        </div>
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        {!query.trim() ? (
          <EmptyState
            icon={Search}
            title="Search your projects"
            description="Type a word from a task, a comment, a decision or a Library note. Archived and deleted items are left out."
          />
        ) : results === null ? (
          <Skeleton lines={4} />
        ) : list.length === 0 && !error ? (
          <EmptyState
            icon={Search}
            title="No results"
            description="Nothing matches every word. Try fewer or different words, or another type or project."
          />
        ) : (
          <ul id={listId} className="nexus-search__results" role="listbox" aria-label="Results">
            {list.map((result, index) => {
              const kind = SEARCH_TYPES[result.type]
              const project = projectOf(result.projectId)
              const excerpt = snippetText(result.snippet)
              return (
                <li
                  key={`${result.type}:${result.id}`}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  aria-label={`${kind.label}: ${result.title}${excerpt ? `. ${excerpt}` : ''}${project ? `. ${project.name}` : ''}`}
                  className={`nexus-search__result${index === activeIndex ? ' is-active' : ''}`}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => open(result)}
                >
                  <Icon icon={kind.icon} className="nexus-search__icon" />
                  <span className="nexus-search__text">
                    <span className="nexus-search__title">
                      {result.type === 'comment' ? `Comment on ${result.title}` : result.title}
                    </span>
                    {result.snippet.length > 0 && (
                      <span className="nexus-search__snippet">
                        <Snippet parts={result.snippet} />
                      </span>
                    )}
                  </span>
                  <span className="nexus-search__meta">
                    <span>{kind.label}</span>
                    {project && (
                      <span className="nexus-search__project">
                        <span
                          className="nexus-search__dot"
                          style={{ background: project.color }}
                          aria-hidden="true"
                        />
                        {project.name}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
