import { useState } from 'react'
import type { ActivityFilter, PlanningWorkItem } from '@shared/nexus-api'
import { useActivityFeed } from '../../hooks/planning/useActivityFeed'
import { Button, InlineAlert, SegmentedControl, Skeleton } from '../../ui'
import { ActivityList, CommentComposer } from './ActivityList'
import { TaskDrawerSection } from './TaskDrawerSection'

const PAGE_SIZE = 20

const FILTER_OPTIONS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'comments', label: 'Comments' },
  { value: 'changes', label: 'Changes' }
]

const EMPTY_TEXT: Record<ActivityFilter, string> = {
  all: 'Nothing has happened to this task yet.',
  comments: 'No comments yet. Write the first one above.',
  changes: 'No changes yet.'
}

/**
 * The drawer's Activity section (P5.2): the comment box, then the task's
 * merged history (comments, changes, status moves and agent runs), newest
 * first, with an All, Comments or Changes filter.
 */
export function TaskActivitySection({ item }: { item: PlanningWorkItem }) {
  const [filter, setFilter] = useState<ActivityFilter>('all')
  const [error, setError] = useState<string | null>(null)
  const feed = useActivityFeed({
    projectId: item.projectId,
    workItemId: item.id,
    filter,
    pageSize: PAGE_SIZE
  })

  return (
    <TaskDrawerSection
      title="Activity"
      className="task-activity"
      actions={
        <SegmentedControl
          label="Show"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={FILTER_OPTIONS}
        />
      }
    >
      <CommentComposer
        onSubmit={async (body) => {
          const result = await window.nexusAPI.addPlanningComment(item.id, body)
          if (!result.ok) {
            setError(result.error)
            return false
          }
          setError(null)
          void feed.reload()
          return true
        }}
      />
      {(error ?? feed.error) && (
        <InlineAlert tone="danger" onDismiss={error ? () => setError(null) : undefined}>
          {error ?? `Couldn't load this task's activity. ${feed.error}`}
        </InlineAlert>
      )}
      {feed.loading ? (
        <Skeleton lines={3} />
      ) : feed.entries.length === 0 ? (
        <p className="task-drawer__muted">{EMPTY_TEXT[filter]}</p>
      ) : (
        <ActivityList
          entries={feed.entries}
          onChanged={() => void feed.reload()}
          onError={setError}
        />
      )}
      {feed.hasMore && (
        <Button
          size="sm"
          variant="ghost"
          className="activity-more"
          loading={feed.loadingMore}
          onClick={() => void feed.loadMore()}
        >
          Show older activity
        </Button>
      )}
    </TaskDrawerSection>
  )
}
