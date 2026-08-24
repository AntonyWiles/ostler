import { useState, useCallback, useEffect } from 'react'
import type { HermesMessage, HermesStatus } from '@shared/nexus-api'

/**
 * Chat history lives only in renderer memory for this first pass — Hermes
 * keeps its own server-side session/memory, so there's nothing to persist
 * locally yet. A future pass can add conversation persistence if needed.
 */
export function useHermesChat() {
  const [messages, setMessages] = useState<HermesMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [status, setStatus] = useState<HermesStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refreshStatus = useCallback(async () => {
    const result = await window.nexusAPI.getHermesStatus()
    if (result.ok) {
      setStatus(result.value)
    } else {
      setStatus({ reachable: false, error: result.error })
    }
  }, [])

  useEffect(() => {
    refreshStatus()
    const cleanup = window.nexusAPI.onHermesStreamChunk((chunk) => {
      if (chunk.done) {
        setStreaming(false)
        return
      }
      setMessages((prev) => {
        if (prev.length === 0) return prev
        const last = prev[prev.length - 1]
        if (last.role === 'assistant') {
          return [...prev.slice(0, -1), { ...last, content: last.content + chunk.content }]
        }
        return [...prev, { role: 'assistant', content: chunk.content, timestamp: Date.now() }]
      })
    })
    return cleanup
  }, [refreshStatus])

  const sendMessage = useCallback(
    async (text: string) => {
      setStreaming(true)
      setError(null)
      const userMsg: HermesMessage = { role: 'user', content: text, timestamp: Date.now() }
      const nextMessages = [...messages, userMsg]
      setMessages(nextMessages)
      try {
        const result = await window.nexusAPI.sendHermesMessage(nextMessages)
        if (!result.ok) {
          setError(result.error)
          setStreaming(false)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
        setStreaming(false)
      }
    },
    [messages]
  )

  const clearConversation = useCallback(() => {
    setMessages([])
    setError(null)
  }, [])

  return { messages, streaming, status, error, sendMessage, clearConversation, refreshStatus }
}
