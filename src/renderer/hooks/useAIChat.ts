import { useState, useCallback, useEffect } from 'react';
import type { AIConversation, AIMessage } from '@shared/nexus-api';

export function useAIChat() {
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [currentConversation, setCurrentConversation] = useState<AIConversation | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    const result = await window.nexusAPI.getConversations();
    if (result.ok) {
      setConversations(result.value);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadConversations();
    const cleanup = window.nexusAPI.onAIStreamChunk((chunk) => {
      if (chunk.done) {
        setStreaming(false);
      } else {
        setMessages((prev) => {
          if (prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          if (last.role === 'assistant') {
            return [
              ...prev.slice(0, -1),
              { ...last, content: last.content + chunk.content }
            ];
          } else {
            return [
              ...prev,
              { role: 'assistant', content: chunk.content, timestamp: Date.now() }
            ];
          }
        });
      }
    });
    return cleanup;
  }, [loadConversations]);

  const loadConversation = useCallback(async (id: string) => {
    setLoading(true);
    const result = await window.nexusAPI.getConversation(id);
    if (result.ok) {
      if (result.value) {
        setCurrentConversation(result.value);
        setMessages(result.value.messages);
      } else {
        setError('Conversation not found');
      }
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  const createConversation = useCallback(async (title?: string) => {
    setLoading(true);
    const result = await window.nexusAPI.createConversation(title);
    if (result.ok) {
      await loadConversations();
      setCurrentConversation(result.value);
      setMessages(result.value.messages);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [loadConversations]);

  const deleteConversation = useCallback(async (id: string) => {
    setLoading(true);
    const result = await window.nexusAPI.deleteConversation(id);
    if (result.ok) {
      await loadConversations();
      if (currentConversation?.id === id) {
        setCurrentConversation(null);
        setMessages([]);
      }
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [loadConversations, currentConversation]);

  const sendMessage = useCallback(async (text: string, projectScope?: string | null) => {
    if (!currentConversation) return;
    setStreaming(true);
    setError(null);
    const userMsg: AIMessage = { role: 'user', content: text, timestamp: Date.now() };
    setMessages((prev) => [...prev, userMsg]);
    try {
      const result = await window.nexusAPI.sendMessage(
        currentConversation.id,
        text,
        projectScope || null
      );
      if (!result.ok) {
        setError(result.error);
        setStreaming(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setStreaming(false);
    }
  }, [currentConversation]);

  return {
    messages,
    conversations,
    currentConversation,
    sendMessage,
    createConversation,
    deleteConversation,
    loadConversation,
    streaming,
    loading,
    error,
  };
}
