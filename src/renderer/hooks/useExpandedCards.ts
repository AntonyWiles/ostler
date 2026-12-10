import { useCallback, useMemo, useState } from 'react'

/**
 * The Board cards unfolded to show their checklist and subtasks, kept per
 * project in localStorage so the board opens as it was left.
 */

export const EXPANDED_CARDS_KEY = 'ostler.board.expandedCards'

function readStored(): Record<string, string[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(EXPANDED_CARDS_KEY) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, string[]>)
      : {}
  } catch {
    return {}
  }
}

export interface ExpandedCards {
  expanded: ReadonlySet<string>
  toggle: (id: string) => void
}

export function useExpandedCards(projectId: string): ExpandedCards {
  const [stored, setStored] = useState(readStored)
  const ids = stored[projectId]
  const expanded = useMemo(() => new Set(Array.isArray(ids) ? ids : []), [ids])
  const toggle = useCallback(
    (id: string) => {
      const next = { ...readStored() }
      const current = new Set(next[projectId] ?? [])
      if (current.has(id)) current.delete(id)
      else current.add(id)
      if (current.size > 0) next[projectId] = [...current]
      else delete next[projectId]
      try {
        localStorage.setItem(EXPANDED_CARDS_KEY, JSON.stringify(next))
      } catch {
        // A full or blocked storage only loses the choice for next time.
      }
      setStored(next)
    },
    [projectId]
  )
  return useMemo(() => ({ expanded, toggle }), [expanded, toggle])
}
