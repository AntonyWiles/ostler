import { useCallback, useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import { extractProposals, stripProposalBlocks } from '@shared/nexus-api'
import type { AIConversation, AIMessage, LibraryItem } from '@shared/nexus-api'
import { useConfig } from '../hooks/useConfig'
import { useConfirm } from '../ui'
import { libraryFileUrl } from '../views/project-detail/library/libraryUi'
import { LibraryAttachPicker } from './LibraryAttachPicker'
import { useStickToBottom } from '../hooks/useStickToBottom'
import { isChatSendShortcut } from '../utils/chatSendKey'
import { EMPTY_TRACKED_PLANNING, ProposalCards, type TrackedPlanning } from './ProjectChatProposals'
import './ProjectNotesChat.css'

interface ProjectNotesChatProps {
  projectId: string
  projectName: string
  onStatusSaved: () => void
}

/** Project-scoped chat history and human-approved status-note export. */
export function ProjectNotesChat({ projectId, projectName, onStatusSaved }: ProjectNotesChatProps) {
  const { config } = useConfig()
  const sendMessageOn = config?.ui.sendMessageOn ?? 'ctrlEnter'
  const confirm = useConfirm()
  const [conversations, setConversations] = useState<AIConversation[]>([])
  const [conversation, setConversation] = useState<AIConversation | null>(null)
  const [messages, setMessages] = useState<AIMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  const [tracked, setTracked] = useState<TrackedPlanning>(EMPTY_TRACKED_PLANNING)
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([])
  const [attachedIds, setAttachedIds] = useState<string[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [visionWarning, setVisionWarning] = useState<string | null>(null)
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null)
  const {
    ref: messagesPaneRef,
    onScroll: onMessagesScroll,
    scrollToBottom: followMessages
  } = useStickToBottom<HTMLDivElement>(
    useMemo(() => ({ messages, streaming }), [messages, streaming])
  )

  // What Planning already holds, so a suggestion that is already there says so
  // instead of offering a duplicate Add.
  const loadTracked = useCallback(async () => {
    const [goals, milestones, workItems] = await Promise.all([
      window.nexusAPI.getPlanningGoals(projectId),
      window.nexusAPI.getPlanningMilestones(projectId),
      window.nexusAPI.getPlanningWorkItems(projectId)
    ])
    setTracked({
      goals: new Set(goals.ok ? goals.value.map((goal) => goal.title.toLowerCase()) : []),
      milestones: new Map(
        milestones.ok
          ? milestones.value.map((milestone) => [milestone.name.toLowerCase(), milestone.id])
          : []
      ),
      workItems: new Set(
        workItems.ok ? workItems.value.map((item) => item.title.toLowerCase()) : []
      )
    })
  }, [projectId])

  useEffect(() => {
    void loadTracked()
  }, [loadTracked])

  // Archived items too, so chips on older messages still show their title.
  const loadLibrary = useCallback(async () => {
    const result = await window.nexusAPI.listLibraryItems(projectId, { includeArchived: true })
    if (result.ok) setLibraryItems(result.value)
  }, [projectId])

  useEffect(() => {
    void loadLibrary()
    setAttachedIds([])
  }, [loadLibrary])

  const libraryById = useMemo(
    () => new Map(libraryItems.map((item) => [item.id, item])),
    [libraryItems]
  )

  const loadConversations = useCallback(async () => {
    const result = await window.nexusAPI.getConversations()
    if (!result.ok) {
      setError(result.error)
      return []
    }
    const projectConversations = result.value.filter((item) => item.projectId === projectId)
    setConversations(projectConversations)
    return projectConversations
  }, [projectId])

  useEffect(() => {
    let active = true
    const load = async () => {
      const projectConversations = await loadConversations()
      if (!active) return
      const existing = projectConversations[0] || null
      setConversation(existing)
      setMessages(existing?.messages || [])
    }
    void load()
    return () => {
      active = false
    }
  }, [loadConversations])

  useEffect(() => {
    const unsubscribe = window.nexusAPI.onAIStreamChunk((chunk) => {
      if (!conversation || chunk.conversationId !== conversation.id) return
      if (chunk.done) {
        setStreaming(false)
        setVisionWarning(chunk.warning ?? null)
        void loadConversations()
        return
      }
      setMessages((previous) => {
        const last = previous[previous.length - 1]
        if (last?.role === 'assistant') {
          return [...previous.slice(0, -1), { ...last, content: last.content + chunk.content }]
        }
        return [...previous, { role: 'assistant', content: chunk.content, timestamp: Date.now() }]
      })
    })
    return unsubscribe
  }, [conversation, loadConversations])

  const createConversation = async () => {
    if (streaming) return
    setError(null)
    setSavedPath(null)
    const result = await window.nexusAPI.createConversation(`${projectName} notes`, projectId)
    if (!result.ok) {
      setError(result.error)
      return
    }
    await loadConversations()
    setConversation(result.value)
    setMessages([])
  }

  const selectConversation = (selected: AIConversation) => {
    if (streaming) return
    setConversation(selected)
    setMessages(selected.messages)
    setError(null)
    setSavedPath(null)
  }

  const deleteConversation = async (selected: AIConversation) => {
    if (streaming) return
    const ok = await confirm({
      title: `Delete the chat “${selected.title}”?`,
      body: 'The conversation and its messages are deleted permanently.',
      confirmLabel: 'Delete chat',
      tone: 'danger'
    })
    if (!ok) return
    const result = await window.nexusAPI.deleteConversation(selected.id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    const remaining = await loadConversations()
    if (conversation?.id === selected.id) {
      const next = remaining[0] || null
      setConversation(next)
      setMessages(next?.messages || [])
    }
  }

  const send = async () => {
    const text = input.trim()
    if (!text || !conversation || streaming) return
    const selectedItemIds = attachedIds
    setInput('')
    setAttachedIds([])
    setPickerOpen(false)
    setError(null)
    setSavedPath(null)
    setVisionWarning(null)
    setLibraryNotice(null)
    setStreaming(true)
    // Sending is an explicit "I am back": follow the reply even if the reader
    // had scrolled up to re-read something.
    followMessages()
    // Shown at once; the stored message (reloaded when the reply finishes)
    // carries the revisions main actually attached.
    const attachments = selectedItemIds.flatMap((id) => {
      const item = libraryById.get(id)
      return item ? [{ libraryItemId: item.id, revision: item.revision }] : []
    })
    setMessages((previous) => [
      ...previous,
      {
        role: 'user',
        content: text,
        timestamp: Date.now(),
        ...(attachments.length > 0 ? { attachments } : {})
      }
    ])
    const result = await window.nexusAPI.sendMessage(
      conversation.id,
      text,
      projectId,
      selectedItemIds
    )
    if (!result.ok) {
      setError(result.error)
      setStreaming(false)
    }
  }

  const toggleAttached = (item: LibraryItem) => {
    setAttachedIds((previous) =>
      previous.includes(item.id) ? previous.filter((id) => id !== item.id) : [...previous, item.id]
    )
  }

  // A human click: the reply becomes a note, human-only like every new note.
  const saveToLibrary = async (message: AIMessage) => {
    const body = stripProposalBlocks(message.content).trim()
    if (!body) return
    setError(null)
    setLibraryNotice(null)
    const firstLine = body
      .split('\n')
      .map((line) => line.replace(/^#+\s*|[*_`]/g, '').trim())
      .find(Boolean)
    const title = (firstLine || `${projectName} chat note`).slice(0, 120)
    const result = await window.nexusAPI.createLibraryItem(projectId, { kind: 'note', title, body })
    if (!result.ok) {
      setError(result.error)
      return
    }
    setLibraryNotice(`Saved to Library as the note "${result.value.title}".`)
    void loadLibrary()
  }

  const saveLatestStatus = async () => {
    const latest = [...messages].reverse().find((message) => message.role === 'assistant')
    if (!latest) return
    setError(null)
    const result = await window.nexusAPI.saveProjectStatusNote(
      projectId,
      stripProposalBlocks(latest.content)
    )
    if (result.ok) {
      setSavedPath(result.value)
      onStatusSaved()
    } else setError(result.error)
  }

  return (
    <section className="nexus-project-notes-chat" aria-label="Project notes chat">
      <aside className="nexus-project-notes-chat-sidebar" aria-label="Project chat history">
        <button
          type="button"
          className="nexus-project-notes-chat-new"
          onClick={() => void createConversation()}
          disabled={streaming}
        >
          + New chat
        </button>
        <div className="nexus-project-notes-chat-history">
          {conversations.length === 0 && <p>No chats yet.</p>}
          {conversations.map((item) => (
            <div
              key={item.id}
              className={`nexus-project-notes-chat-history-item ${conversation?.id === item.id ? 'active' : ''}`}
            >
              <button
                type="button"
                onClick={() => selectConversation(item)}
                disabled={streaming}
                title={item.title}
              >
                {item.title}
              </button>
              <button
                type="button"
                className="nexus-project-notes-chat-delete"
                onClick={() => void deleteConversation(item)}
                disabled={streaming}
                aria-label={`Delete ${item.title}`}
                title="Delete chat"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </aside>
      <div className="nexus-project-notes-chat-main">
        <div className="nexus-project-notes-chat-heading">
          <div>
            <h2>{conversation?.title || 'Project notes'}</h2>
            <p>Ask Nexus about this project, then save a response as a status note.</p>
          </div>
          <button
            type="button"
            onClick={saveLatestStatus}
            disabled={streaming || !messages.some((m) => m.role === 'assistant')}
          >
            Save latest as status
          </button>
        </div>
        <div
          ref={messagesPaneRef}
          onScroll={onMessagesScroll}
          className="nexus-project-notes-chat-messages"
        >
          {!conversation && <p className="nexus-project-detail-empty">Create a chat to begin.</p>}
          {conversation && messages.length === 0 && (
            <p className="nexus-project-detail-empty">
              Start with a note, question, or status update. Nexus can also suggest goals,
              milestones and tasks for you to add.
            </p>
          )}
          {messages.map((message, index) => {
            const isAssistant = message.role === 'assistant'
            // Cards wait for the reply to finish so they do not shuffle in mid-stream.
            const proposals =
              isAssistant && !(streaming && index === messages.length - 1)
                ? extractProposals(message.content)
                : []
            return (
              <div
                key={`${message.timestamp}-${index}`}
                className={`nexus-project-notes-chat-message ${message.role}`}
              >
                <div className="nexus-project-notes-chat-bubble">
                  {isAssistant ? (
                    <Markdown rehypePlugins={[rehypeSanitize]}>
                      {stripProposalBlocks(message.content)}
                    </Markdown>
                  ) : (
                    message.content
                  )}
                  {message.attachments && message.attachments.length > 0 && (
                    <ul className="nexus-chat-attachments" aria-label="Attached from Library">
                      {message.attachments.map((attachment) => {
                        const item = libraryById.get(attachment.libraryItemId)
                        return (
                          <li
                            key={attachment.libraryItemId}
                            className="nexus-chat-attachment-chip"
                            title={
                              item
                                ? `${item.title} (revision ${attachment.revision})`
                                : 'Removed from the library'
                            }
                          >
                            {item?.file?.hasThumbnail && (
                              <img src={libraryFileUrl(item, 'thumb')} alt="" />
                            )}
                            <span>{item?.title ?? 'Removed item'}</span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  {proposals.length > 0 && (
                    <ProposalCards
                      projectId={projectId}
                      proposals={proposals}
                      tracked={tracked}
                      onAdded={() => void loadTracked()}
                    />
                  )}
                  {isAssistant && !(streaming && index === messages.length - 1) && (
                    <div className="nexus-project-notes-chat-message-actions">
                      <button
                        type="button"
                        onClick={() => void saveToLibrary(message)}
                        title="Save this reply to the Library as a human-only note"
                      >
                        Save to Library
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
          {streaming && <p className="nexus-project-notes-chat-thinking">Nexus is writing…</p>}
        </div>
        {error && <p className="nexus-project-notes-chat-error">{error}</p>}
        {visionWarning && <p className="nexus-project-notes-chat-warning">{visionWarning}</p>}
        {libraryNotice && <p className="nexus-project-notes-chat-saved">{libraryNotice}</p>}
        {attachedIds.length > 0 && (
          <ul className="nexus-chat-attachments pending" aria-label="Attached to the next message">
            {attachedIds.map((id) => {
              const item = libraryById.get(id)
              return (
                <li key={id} className="nexus-chat-attachment-chip">
                  {item?.file?.hasThumbnail && <img src={libraryFileUrl(item, 'thumb')} alt="" />}
                  <span>{item?.title ?? id}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item?.title ?? 'attachment'}`}
                    onClick={() =>
                      setAttachedIds((previous) => previous.filter((entry) => entry !== id))
                    }
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {savedPath && (
          <p className="nexus-project-notes-chat-saved">Saved outside the project: {savedPath}</p>
        )}
        <div className="nexus-project-notes-chat-input">
          <div className="nexus-project-notes-chat-attach">
            <button
              type="button"
              onClick={() => {
                if (!pickerOpen) void loadLibrary()
                setPickerOpen((open) => !open)
              }}
              disabled={!conversation || streaming}
              aria-expanded={pickerOpen}
              title="Attach library items to your next message"
            >
              Attach from Library{attachedIds.length > 0 ? ` (${attachedIds.length})` : ''}
            </button>
            {pickerOpen && (
              <LibraryAttachPicker
                items={libraryItems}
                selectedIds={attachedIds}
                onToggle={toggleAttached}
                onClose={() => setPickerOpen(false)}
              />
            )}
          </div>
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={
              sendMessageOn === 'enter'
                ? 'Add a note or ask Nexus about this project… (Enter to send, Shift+Enter for newline)'
                : 'Add a note or ask Nexus about this project… (Ctrl+Enter to send)'
            }
            disabled={!conversation || streaming}
            onKeyDown={(event) => {
              if (isChatSendShortcut(event, sendMessageOn)) {
                event.preventDefault()
                void send()
              }
            }}
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={!conversation || streaming || !input.trim()}
          >
            Send
          </button>
        </div>
      </div>
    </section>
  )
}
