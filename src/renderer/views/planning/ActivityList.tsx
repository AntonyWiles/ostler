import { useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type { ActivityEntry, PlanningComment } from '@shared/nexus-api'
import { usePeople } from '../../context/PeopleContext'
import { useConfig } from '../../hooks/useConfig'
import { isChatSendShortcut } from '../../utils/chatSendKey'
import { Avatar, Button, IconButton, TextArea, useToast } from '../../ui'
import { absoluteTimeText, relativeTimeText } from '../../ui/date-text'
import {
  Bot,
  Icon,
  Pencil,
  Plug,
  Settings,
  Sparkles,
  Trash2,
  User,
  type LucideIcon
} from '../../ui/icons'
import { PersonAvatar } from './AssigneeField'
import './Activity.css'
import { t } from '@shared/i18n'

const ACTOR_ICONS: Partial<Record<ActivityEntry['actor']['kind'], LucideIcon>> = {
  agent: Bot,
  'nexus-ai': Sparkles,
  automation: Plug,
  system: Settings
}

/** Who did it: the person's avatar, or an icon for an agent, Nexus AI, automation or Nexus itself. */
export function ActivityActorMark({ actor }: { actor: ActivityEntry['actor'] }) {
  const people = usePeople()
  const person = actor.personId ? people.byId.get(actor.personId) : undefined
  if (person) return <PersonAvatar person={person} />
  const icon = ACTOR_ICONS[actor.kind]
  if (icon) {
    return (
      <span className="activity-actor activity-actor--icon" role="img" aria-label={actor.name}>
        <Icon icon={icon} />
      </span>
    )
  }
  if (actor.kind === 'human' && actor.name !== 'Someone')
    return <Avatar name={actor.name} size="sm" />
  return (
    <span className="activity-actor activity-actor--icon" role="img" aria-label={actor.name}>
      <Icon icon={User} />
    </span>
  )
}

/** "5 minutes ago", with the exact time on hover. */
export function ActivityTime({ at }: { at: number }) {
  const exact = absoluteTimeText(at)
  return (
    <time className="activity-time" dateTime={new Date(at).toISOString()} title={exact}>
      {relativeTimeText(at)}
    </time>
  )
}

/**
 * The comment box (P5.2). It sends on Ctrl+Enter, or on Enter when Settings
 * says so: the same rule as the notes chat.
 */
export function CommentComposer({
  label = t('tasks:activityList.comment'),
  initial = '',
  submitLabel = t('tasks:activityList.comment'),
  onSubmit,
  onCancel,
  autoFocus
}: {
  label?: string
  initial?: string
  submitLabel?: string
  onSubmit: (body: string) => Promise<boolean>
  onCancel?: () => void
  autoFocus?: boolean
}) {
  const { config } = useConfig()
  const sendOn = config?.ui.sendMessageOn ?? 'ctrlEnter'
  const [body, setBody] = useState(initial)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!body.trim() || busy) return
    setBusy(true)
    const done = await onSubmit(body)
    setBusy(false)
    if (done && !onCancel) setBody('')
  }
  return (
    <div className="comment-composer">
      <TextArea
        label={label}
        hideLabel
        rows={2}
        maxRows={12}
        value={body}
        autoFocus={autoFocus}
        placeholder={
          sendOn === 'enter'
            ? t('tasks:activityList.writeCommentMarkdownWorks')
            : t('tasks:activityList.writeCommentMarkdownWorks2')
        }
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && onCancel) {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (isChatSendShortcut(event, sendOn)) {
            event.preventDefault()
            void submit()
          }
        }}
      />
      <div className="comment-composer__actions">
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('tasks:activityList.cancel')}
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          disabled={!body.trim()}
          disabledReason={body.trim() ? undefined : t('tasks:activityList.writeSomethingFirst')}
          onClick={() => void submit()}
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}

/** A comment's text, rendered as sanitized markdown: scripts and `javascript:` links stay inert. */
export function CommentBody({ body }: { body: string }) {
  return (
    <div className="activity-comment__body">
      <Markdown rehypePlugins={[rehypeSanitize]}>{body}</Markdown>
    </div>
  )
}

/** A comment in the feed, with Edit and Delete (Delete offers undo). */
function CommentEntry({
  entry,
  comment,
  onChanged,
  onError
}: {
  entry: ActivityEntry
  comment: PlanningComment
  onChanged: () => void
  onError: (message: string) => void
}) {
  const { toastUndo } = useToast()
  const [editing, setEditing] = useState(false)
  const edited = comment.updatedAt > comment.createdAt

  const remove = async () => {
    const result = await window.nexusAPI.deletePlanningComment(comment.id)
    if (!result.ok) return onError(result.error)
    onChanged()
    toastUndo(t('tasks:activityList.commentDeleted'), async () => {
      const restored = await window.nexusAPI.restorePlanningComment(comment.id)
      if (!restored.ok) onError(restored.error)
      onChanged()
    })
  }

  return (
    <ActivityRow
      entry={entry}
      headline={
        <>
          <strong className="activity-row__actor">{entry.actor.name}</strong>
          {edited && <span className="activity-row__muted"> {t('tasks:activityList.edited')}</span>}
        </>
      }
      actions={
        editing ? null : (
          <>
            <IconButton
              size="sm"
              icon={Pencil}
              label={t('tasks:activityList.editComment')}
              onClick={() => setEditing(true)}
            />
            <IconButton
              size="sm"
              icon={Trash2}
              label={t('tasks:activityList.deleteComment')}
              onClick={() => void remove()}
            />
          </>
        )
      }
    >
      {editing ? (
        <CommentComposer
          label={t('tasks:activityList.editComment')}
          initial={comment.body}
          submitLabel={t('tasks:activityList.saveComment')}
          autoFocus
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            const result = await window.nexusAPI.updatePlanningComment(comment.id, body)
            if (!result.ok) {
              onError(result.error)
              return false
            }
            setEditing(false)
            onChanged()
            return true
          }}
        />
      ) : (
        <CommentBody body={comment.body} />
      )}
    </ActivityRow>
  )
}

/** One line of history: who, what, when; a comment adds its body beneath. */
function ActivityRow({
  entry,
  headline,
  actions,
  context,
  children
}: {
  entry: ActivityEntry
  headline: ReactNode
  actions?: ReactNode
  context?: ReactNode
  children?: ReactNode
}) {
  return (
    <li className={`activity-row activity-row--${entry.kind}`}>
      <ActivityActorMark actor={entry.actor} />
      <div className="activity-row__main">
        <div className="activity-row__head">
          <span className="activity-row__summary">{headline}</span>
          <ActivityTime at={entry.at} />
          {actions && <span className="activity-row__actions">{actions}</span>}
        </div>
        {context}
        {children}
      </div>
    </li>
  )
}

/**
 * The merged history (P5.2): comments with their text, everything else as
 * one sentence. `onOpenTask` makes each entry name its task (the project feed).
 */
export function ActivityList({
  entries,
  onChanged,
  onError,
  onOpenTask,
  canOpenTask = () => true
}: {
  entries: ActivityEntry[]
  onChanged: () => void
  onError: (message: string) => void
  onOpenTask?: (workItemId: string) => void
  /** Whether a task can be opened; an archived or deleted one is named without a link. */
  canOpenTask?: (workItemId: string) => boolean
}) {
  return (
    <ul className="activity-list">
      {entries.map((entry) => {
        const context = !onOpenTask ? null : !canOpenTask(entry.workItemId) ? (
          <span className="activity-row__task" title={entry.workItemTitle}>
            {entry.workItemTitle}
          </span>
        ) : (
          <button
            type="button"
            className="activity-row__task"
            title={t('tasks:activityList.open', { workItemTitle: entry.workItemTitle })}
            onClick={() => onOpenTask(entry.workItemId)}
          >
            {entry.workItemTitle}
          </button>
        )
        if (entry.kind === 'comment' && entry.comment && !onOpenTask) {
          return (
            <CommentEntry
              key={entry.id}
              entry={entry}
              comment={entry.comment}
              onChanged={onChanged}
              onError={onError}
            />
          )
        }
        return (
          <ActivityRow key={entry.id} entry={entry} headline={entry.summary} context={context}>
            {entry.kind === 'comment' && entry.comment && onOpenTask && (
              <p className="activity-row__excerpt">{entry.comment.body}</p>
            )}
          </ActivityRow>
        )
      })}
    </ul>
  )
}
