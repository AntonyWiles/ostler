import { useCallback, useEffect, useRef, useState } from 'react'
import type { Result } from '@shared/ostler-api'

/**
 * Reads something Home or the Inbox shows, and reads it again whenever main
 * pushes `home` (P5.6): a task written anywhere, a reminder fired, an agent
 * asking, a project enabled or disabled. Null until the first read.
 */
export function useHomeFeed<T>(load: () => Promise<Result<T>>, deps: unknown[] = []) {
  const [value, setValue] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(load)
  latest.current = load

  const reload = useCallback(async () => {
    const result = await latest.current()
    if (result.ok) {
      setValue(result.value)
      setError(null)
    } else setError(result.error)
  }, [])

  useEffect(() => {
    void reload()
    return window.ostlerAPI.onProjectStateChange((update) => {
      if (update.field === 'home') void reload()
    })
  }, [reload, ...deps])

  return { value, setValue, error, reload }
}
