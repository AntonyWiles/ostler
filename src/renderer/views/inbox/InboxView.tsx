import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { InboxEntry, InboxItemKind, InboxList, Result } from '@shared/nexus-api'
import { useNexus } from '../../context/NexusContext'
import { useHomeFeed } from '../../hooks/useHomeFeed'
import { useUndoImport } from '../../hooks/useUndoImport'
import { inboxPath, projectPath, settingsPath, taskPath } from '../../navigation/paths'
import {
  Button,
  EmptyState,
  IconButton,
  InlineAlert,
  Menu,
  PageHeader,
  SegmentedControl,
  Skeleton,
  useToast
} from '../../ui'
import { absoluteTimeText, relativeTimeText } from '../../ui/date-text'
import {
  Archive,
  Ban,
  Bell,
  CheckCheck,
  CircleAlert,
  Clock,
  Download,
  Eye,
  FileInput,
  Icon,
  Inbox,
  Mail,
  MailOpen,
  Undo2,
  type LucideIcon
} from '../../ui/icons'
import './InboxView.css'

const KINDS: Record<InboxItemKind, { label: string; icon: LucideIcon }> = {
  reminder: { label: 'Reminder', icon: Bell },
  question: { label: 'Agent question', icon: CircleAlert },
  review: { label: 'Waiting for review', icon: Eye },
  blocker: { label: 'Blocker reported', icon: Ban },
  import: { label: 'Import', icon: FileInput },
  update: { label: 'Update', icon: Download }
}

/**
 * The Inbox (P5.6, information-architecture.md "Home and Inbox"): what
 * happened that wants attention, newest first, across every project.
 * Reminders that fired, agent questions, reviews waiting and blockers
 * reported, imports (P6.1) and a downloaded update (P10.1). Items can be opened, marked read or unread,
 * archived (with undo); reminders can be snoozed and imports undone.
 */
export function InboxView() {
  const navigate = useNavigate()
  const { projects } = useNexus()
  const { toast, toastUndo } = useToast()
  const feed = useHomeFeed(() => window.nexusAPI.getInbox())
  const undoImport = useUndoImport()
  const [show, setShow] = useState<'all' | 'unread'>('all')
  const list = feed.value

  /** Runs an Inbox change and shows its result at once. */
  const change = async (call: Promise<Result<InboxList>>, failure: string) => {
    const result = await call
    if (result.ok) feed.setValue(result.value)
    else toast({ title: failure, body: result.error, tone: 'danger' })
    return result.ok
  }

  const open = (item: InboxEntry) => {
    if (item.readAt === null)
      void change(window.nexusAPI.setInboxRead([item.key], true), "Couldn't mark it read")
    if (item.kind === 'update') navigate(settingsPath('about'))
    else if (item.projectId && item.taskId) navigate(taskPath(item.projectId, item.taskId))
    else if (item.projectId && (item.kind === 'question' || item.kind === 'review'))
      navigate(projectPath(item.projectId, 'agents'))
    else if (item.projectId) navigate(projectPath(item.projectId))
    else navigate(inboxPath())
  }

  const archive = async (item: InboxEntry) => {
    const ok = await change(window.nexusAPI.archiveInboxItems([item.key]), "Couldn't archive it")
    if (ok)
      toastUndo('Archived', () =>
        change(window.nexusAPI.unarchiveInboxItems([item.key]), "Couldn't bring it back")
      )
  }

  const snooze = async (item: InboxEntry, until: 'hour' | 'tomorrow') => {
    const ok = await change(
      window.nexusAPI.snoozeInboxReminder(item.key, until),
      "Couldn't snooze the reminder"
    )
    if (ok)
      toast({
        title: until === 'hour' ? 'Snoozed for an hour' : 'Snoozed until tomorrow at 09:00',
        tone: 'success'
      })
  }

  const items = (list?.items ?? []).filter((item) => show === 'all' || item.readAt === null)
  const projectOf = (id: string | null) => projects.find((project) => project.id === id)

  return (
    <div className="nexus-inbox">
      <PageHeader
        title="Inbox"
        subtitle={
          list
            ? list.unreadCount === 0
              ? 'Everything is read.'
              : `${list.unreadCount} unread`
            : undefined
        }
        actions={
          <>
            <SegmentedControl
              label="Show"
              size="sm"
              value={show}
              onChange={setShow}
              options={[
                { value: 'all', label: 'All' },
                { value: 'unread', label: 'Unread' }
              ]}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={CheckCheck}
              disabled={!list || list.unreadCount === 0}
              onClick={() =>
                void change(window.nexusAPI.markAllInboxRead(), "Couldn't mark everything read")
              }
            >
              Mark all as read
            </Button>
          </>
        }
      />
      <div className="nexus-inbox__content">
        {feed.error && (
          <InlineAlert tone="danger">{`Couldn't load the Inbox. ${feed.error}`}</InlineAlert>
        )}
        {list === null ? (
          <Skeleton lines={4} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={
              show === 'unread' && list.items.length > 0 ? 'Nothing unread' : "You're all caught up"
            }
            description="Reminders that fire, blockers that are reported and, with agents on, their questions and work waiting for review show up here."
          />
        ) : (
          <ul className="nexus-inbox__list" aria-label="Inbox items">
            {items.map((item) => {
              const kind = KINDS[item.kind]
              const project = projectOf(item.projectId)
              const unread = item.readAt === null
              return (
                <li key={item.key} className={`nexus-inbox__item${unread ? ' is-unread' : ''}`}>
                  <button
                    type="button"
                    className="nexus-inbox__open"
                    onClick={() => open(item)}
                    aria-label={`${unread ? 'Unread. ' : ''}${kind.label}: ${item.title}. ${item.body}`}
                  >
                    <span className={`nexus-inbox__icon nexus-inbox__icon--${item.kind}`}>
                      <Icon icon={kind.icon} />
                    </span>
                    <span className="nexus-inbox__text">
                      <span className="nexus-inbox__title">{item.title}</span>
                      <span className="nexus-inbox__body">{item.body}</span>
                    </span>
                    <span className="nexus-inbox__meta">
                      {project && (
                        <span className="nexus-inbox__project">
                          <span
                            className="nexus-inbox__dot"
                            style={{ background: project.color }}
                            aria-hidden="true"
                          />
                          {project.name}
                        </span>
                      )}
                      <time
                        dateTime={new Date(item.createdAt).toISOString()}
                        title={absoluteTimeText(item.createdAt)}
                      >
                        {relativeTimeText(item.createdAt)}
                      </time>
                    </span>
                  </button>
                  <span className="nexus-inbox__actions">
                    {item.kind === 'reminder' && (
                      <Menu
                        label="Snooze"
                        placement="bottom-end"
                        renderTrigger={(trigger) => (
                          <IconButton {...trigger} label="Snooze" icon={Clock} size="sm" />
                        )}
                        items={[
                          { label: 'For an hour', onSelect: () => void snooze(item, 'hour') },
                          {
                            label: 'Until tomorrow at 09:00',
                            onSelect: () => void snooze(item, 'tomorrow')
                          }
                        ]}
                      />
                    )}
                    {item.kind === 'import' && (
                      <IconButton
                        label="Undo import"
                        icon={Undo2}
                        size="sm"
                        onClick={() =>
                          void undoImport(
                            item.key.slice('import:'.length),
                            () => void feed.reload()
                          )
                        }
                      />
                    )}
                    <IconButton
                      label={unread ? 'Mark as read' : 'Mark as unread'}
                      icon={unread ? MailOpen : Mail}
                      size="sm"
                      onClick={() =>
                        void change(
                          window.nexusAPI.setInboxRead([item.key], unread),
                          "Couldn't change it"
                        )
                      }
                    />
                    <IconButton
                      label="Archive"
                      icon={Archive}
                      size="sm"
                      onClick={() => void archive(item)}
                    />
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
