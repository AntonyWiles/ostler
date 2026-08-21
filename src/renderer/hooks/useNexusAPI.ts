import { useState, useCallback } from 'react'
import type { Result } from '@shared/nexus-api'

export function useNexusCall<T>() {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const execute = useCallback(
    async (fn: () => Promise<Result<T>>) => {
      setLoading(true)
      setError(null)
      try {
        const result = await fn()
        if (result.ok) {
          setData(result.value)
        } else {
          setError(result.error)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
      } finally {
        setLoading(false)
      }
      return data
    },
    [data]
  )

  return { data, loading, error, execute, setData }
}
