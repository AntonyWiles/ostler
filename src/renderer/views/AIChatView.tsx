import React, { useState, useEffect, useRef } from 'react'
import { useAIChat } from '../hooks/useAIChat'
import { useNexus } from '../context/NexusContext'
import { useConfig } from '../hooks/useConfig'
import { isChatSendShortcut } from '../utils/chatSendKey'
import './AIChatView.css'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'

export function AIChatView() {
  const {
    conversations,
    currentConversation,
    loadConversation,
    createConversation,
    sendMessage,
    streaming,
    messages
  } = useAIChat()
  const { projects } = useNexus()
  const { config } = useConfig()
  const sendMessageOn = config?.ui.sendMessageOn ?? 'ctrlEnter'
  const [input, setInput] = useState('')
  const [scope, setScope] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = () => {
    if (!input.trim() || streaming) return
    sendMessage(input, scope)
    setInput('')
  }

  return (
    <div className="nexus-chat-container">
      <div className="nexus-chat-sidebar">
        <button
          className="nexus-chat-new-btn"
          onClick={() => createConversation('New Conversation')}
        >
          + New Chat
        </button>
        <div className="nexus-chat-list">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className={`nexus-chat-item ${currentConversation?.id === conv.id ? 'active' : ''}`}
              onClick={() => loadConversation(conv.id)}
            >
              <span>{conv.title}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="nexus-chat-main">
        {currentConversation ? (
          <>
            <div className="nexus-chat-header">
              <h2>{currentConversation.title}</h2>
              <select value={scope || ''} onChange={(e) => setScope(e.target.value || null)}>
                <option value="">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="nexus-chat-messages">
              {messages.map((msg, idx) => (
                <div key={`${msg.timestamp}-${idx}`} className={`nexus-chat-message ${msg.role}`}>
                  <div className="nexus-chat-bubble">
                    {msg.role === 'user' ? (
                      msg.content
                    ) : (
                      <Markdown rehypePlugins={[rehypeSanitize]}>{msg.content}</Markdown>
                    )}
                  </div>
                </div>
              ))}
              {streaming && (
                <div className="nexus-chat-typing">
                  <span>.</span>
                  <span>.</span>
                  <span>.</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <div className="nexus-chat-input-area">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (isChatSendShortcut(e, sendMessageOn)) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder={
                  sendMessageOn === 'enter'
                    ? 'Ask about your projects... (Enter to send, Shift+Enter for newline)'
                    : 'Ask about your projects... (Ctrl+Enter to send)'
                }
                rows={Math.max(1, Math.min(6, input.split('\n').length))}
              />
              <button onClick={handleSend} disabled={streaming || !input.trim()}>
                Send
              </button>
            </div>
          </>
        ) : (
          <div className="nexus-chat-empty">
            <h2>AI Assistant</h2>
            <p>Select a conversation or start a new one.</p>
            <div className="nexus-chat-prompts">
              <button
                onClick={async () => {
                  await createConversation('Recent Activity Overview')
                  setInput('What changed across all projects today?')
                }}
              >
                What changed across all projects today?
              </button>
              <button
                onClick={async () => {
                  await createConversation('Project Status')
                  setInput('Summarize the recent activity of watched projects')
                }}
              >
                Summarize the recent activity of watched projects
              </button>
              <button
                onClick={async () => {
                  await createConversation('Churn Analysis')
                  setInput('Which projects have the most file churn?')
                }}
              >
                Which projects have the most file churn?
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
