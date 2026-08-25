import React, { useState, useEffect, useRef } from 'react'
import { useHermesChat } from '../hooks/useHermesChat'
import { useConfig } from '../hooks/useConfig'
import { isChatSendShortcut } from '../utils/chatSendKey'
import './HermesAgentView.css'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'

export function HermesAgentView() {
  const { messages, streaming, status, error, sendMessage, clearConversation, refreshStatus } =
    useHermesChat()
  const { config } = useConfig()
  const sendMessageOn = config?.ui.sendMessageOn ?? 'ctrlEnter'
  const [input, setInput] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = () => {
    if (!input.trim() || streaming) return
    sendMessage(input)
    setInput('')
  }

  return (
    <div className="nexus-chat-container">
      <div className="nexus-chat-main">
        <div className="nexus-chat-header">
          <h2>Hermes Agent</h2>
          <div className="nexus-hermes-status">
            <span
              className={`nexus-hermes-dot ${status?.reachable ? 'online' : 'offline'}`}
              title={status?.error || (status?.reachable ? 'Connected' : 'Unreachable')}
            />
            <span>{status?.reachable ? 'Connected' : 'Unreachable'}</span>
            <button onClick={refreshStatus} className="nexus-hermes-refresh">
              ↻
            </button>
            <button onClick={clearConversation} className="nexus-hermes-refresh">
              New chat
            </button>
          </div>
        </div>

        {!status?.reachable && (
          <div className="nexus-hermes-banner">
            Can&apos;t reach the Hermes gateway at the configured URL. Make sure it&apos;s running (
            <code>hermes gateway status</code>) and that the API key is set in Settings.
          </div>
        )}

        <div className="nexus-chat-messages">
          {messages.length === 0 && (
            <div className="nexus-chat-empty">
              <h2>Talk to Hermes</h2>
              <p>Your messages go to your local Hermes agent, not the Nexus observer AI.</p>
            </div>
          )}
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
          {error && <div className="nexus-hermes-error">{error}</div>}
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
                ? 'Message Hermes... (Enter to send, Shift+Enter for newline)'
                : 'Message Hermes... (Ctrl+Enter to send)'
            }
            rows={Math.max(1, Math.min(6, input.split('\n').length))}
          />
          <button onClick={handleSend} disabled={streaming || !input.trim()}>
            Send
          </button>
        </div>
      </div>
    </div>
  )
}
