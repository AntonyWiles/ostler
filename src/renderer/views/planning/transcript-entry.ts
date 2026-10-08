import type { SessionTranscriptEntry } from '@shared/nexus-api'

/** What one transcript entry is, for its bubble and label. */
export type TranscriptEntryKind =
  'tool-call' | 'tool-result' | 'task' | 'answer' | 'assistant' | 'question' | 'security' | 'system'

export const TRANSCRIPT_KIND_LABEL: Record<TranscriptEntryKind, string> = {
  'tool-call': 'Tool call',
  'tool-result': 'Tool result',
  task: 'Task / User',
  answer: 'Answer',
  assistant: 'Assistant',
  question: 'Agent question',
  security: 'Security alert',
  system: 'System'
}

export function transcriptEntryKind(entry: SessionTranscriptEntry): TranscriptEntryKind {
  const content = entry.content
  if (entry.role === 'tool') {
    // A call and what it returned are recorded separately, so the feed reads
    // as command then output rather than two Tool rows.
    return content.split('\n')[0].endsWith(' →') ? 'tool-result' : 'tool-call'
  }
  if (entry.role === 'user') {
    return content.startsWith('[Human Answer]') || content.startsWith('[User answer]')
      ? 'answer'
      : 'task'
  }
  if (entry.role === 'assistant') {
    return content.startsWith('[Question to human]') || content.startsWith('[Agent Question]')
      ? 'question'
      : 'assistant'
  }
  if (
    content.startsWith('[Defense-in-depth blocked]') ||
    content.startsWith('[Security Violation]')
  )
    return 'security'
  return 'system'
}
