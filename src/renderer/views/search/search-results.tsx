import { Fragment } from 'react'
import type { SearchEntityType, SearchResult, SearchSnippetPart } from '@shared/nexus-api'
import { projectPath, taskPath } from '../../navigation/paths'
import {
  FileText,
  Flag,
  ListChecks,
  MessageSquare,
  Milestone,
  Scale,
  type LucideIcon
} from '../../ui/icons'

/** Each kind of result: its group heading, one-word name and icon. */
export const SEARCH_TYPES: Record<
  SearchEntityType,
  { group: string; label: string; icon: LucideIcon }
> = {
  task: { group: 'Tasks', label: 'Task', icon: ListChecks },
  comment: { group: 'Comments', label: 'Comment', icon: MessageSquare },
  decision: { group: 'Decisions', label: 'Decision', icon: Scale },
  library: { group: 'Library', label: 'Library item', icon: FileText },
  milestone: { group: 'Milestones', label: 'Milestone', icon: Milestone },
  goal: { group: 'Goals', label: 'Goal', icon: Flag }
}

/**
 * Where a result opens, in place: a task or comment in the task's drawer,
 * a Library item in the Library, a decision, milestone or goal in its view
 * with its editor open.
 */
export function searchResultPath(result: SearchResult): string {
  switch (result.type) {
    case 'task':
    case 'comment':
      return taskPath(result.projectId, result.workItemId ?? result.id)
    case 'library':
      return projectPath(result.projectId, 'library', { item: result.id })
    case 'decision':
      return projectPath(result.projectId, 'decisions', { decision: result.id })
    case 'milestone':
      return projectPath(result.projectId, 'milestones', { edit: `milestone:${result.id}` })
    case 'goal':
      return projectPath(result.projectId, 'milestones', { edit: `goal:${result.id}` })
  }
}

/** A snippet with its matching words marked. */
export function Snippet({ parts }: { parts: readonly SearchSnippetPart[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.match ? (
          <mark key={index}>{part.text}</mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        )
      )}
    </>
  )
}

/** The snippet as plain words, for an accessible name. */
export function snippetText(parts: readonly SearchSnippetPart[]): string {
  return parts.map((part) => part.text).join('')
}
