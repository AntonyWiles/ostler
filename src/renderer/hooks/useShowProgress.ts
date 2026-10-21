import { useEffect, useState } from 'react'

/**
 * Show my progress (N3.6): read from config, and again whenever main says a
 * setting changed. False until read, so Home asks for nothing extra while
 * the setting is off.
 */
export function useShowProgress(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const result = await window.ostlerAPI.getConfig()
      if (!cancelled && result.ok) setOn(result.value.ui?.showProgress === true)
    }
    void load()
    const unsubscribe = window.ostlerAPI.onProjectStateChange((update) => {
      if (update.field === 'config') void load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])
  return on
}
