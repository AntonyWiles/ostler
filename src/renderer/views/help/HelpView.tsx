import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { GUIDE_PAGES, findGuidePage } from '../../help/guide'
import { GuideMarkdown } from '../../help/GuideMarkdown'
import { helpPath } from '../../navigation/paths'
import { EmptyState, SearchField } from '../../ui'
import { BookOpen } from '../../ui/icons'
import './HelpView.css'

/** How many times `query` appears in `text`, ignoring case. */
function countMatches(text: string, query: string): number {
  const needle = query.trim().toLowerCase()
  if (!needle) return 0
  const haystack = text.toLowerCase()
  let count = 0
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    count += 1
  }
  return count
}

/**
 * The user guide at `/help/:page` (P8.1): the bundled pages of
 * `docs/user-guide/`, a page list, and a search that narrows the list to the
 * pages that mention the words and highlights them in the open page. It works
 * offline: nothing is fetched.
 */
export function HelpView() {
  const { page } = useParams<{ page?: string }>()
  const current = findGuidePage(page)
  const [query, setQuery] = useState('')
  const articleRef = useRef<HTMLElement | null>(null)

  const matches = useMemo(
    () =>
      GUIDE_PAGES.map((entry) => ({
        page: entry,
        count: countMatches(`${entry.title}\n${entry.body}`, query)
      })),
    [query]
  )
  const searching = query.trim() !== ''
  const listed = searching ? matches.filter((entry) => entry.count > 0) : matches
  const here = matches.find((entry) => entry.page.slug === current?.slug)?.count ?? 0

  // A new page starts at its top.
  useEffect(() => {
    articleRef.current?.scrollTo?.({ top: 0 })
  }, [current?.slug])

  if (!current) {
    const first = GUIDE_PAGES[0]
    return first ? <Navigate to={helpPath(first.slug)} replace /> : <NoGuide />
  }

  return (
    <div className="nexus-help">
      <nav className="nexus-help-nav" aria-label="User guide pages">
        <h1 className="nexus-help-nav-title">User guide</h1>
        <SearchField
          label="Search the guide"
          placeholder="Search the guide"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          slashShortcut
        />
        {searching && (
          <p className="nexus-help-nav-status" role="status">
            {listed.length === 0
              ? 'No page mentions that.'
              : `Found on ${plural(listed.length, 'page')}.`}
          </p>
        )}
        <ul>
          {listed.map(({ page: entry, count }) => (
            <li key={entry.slug}>
              <Link
                to={helpPath(entry.slug)}
                className="nexus-help-nav-link"
                aria-current={entry.slug === current.slug ? 'page' : undefined}
              >
                <span>{entry.title}</span>
                {searching && (
                  <span
                    className="nexus-help-nav-count"
                    aria-label={plural(count, 'match', 'matches')}
                  >
                    {count}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <article className="nexus-help-page" ref={articleRef} aria-labelledby="nexus-help-title">
        <h2 id="nexus-help-title" className="nexus-help-title">
          {current.title}
        </h2>
        {searching && (
          <p className="nexus-help-page-status" role="status">
            {here === 0
              ? 'Not on this page.'
              : `${plural(here, 'match', 'matches')} on this page, highlighted.`}
          </p>
        )}
        <div className="nexus-help-markdown">
          <GuideMarkdown highlight={query}>{current.body}</GuideMarkdown>
        </div>
      </article>
    </div>
  )
}

function NoGuide() {
  return (
    <EmptyState
      icon={BookOpen}
      title="The user guide isn't in this build"
      description={`Read it online in the ${BRAND.name} repository, in the docs/user-guide folder.`}
    />
  )
}
