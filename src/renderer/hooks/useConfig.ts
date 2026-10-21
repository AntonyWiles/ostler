import { useState, useEffect, useCallback } from 'react'
import type { RendererConfig, RendererConfigUpdate } from '@shared/ostler-api'
import { t } from '@shared/i18n'

export function useConfig() {
  const [config, setConfig] = useState<RendererConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const loadConfig = async () => {
      setLoading(true)
      try {
        const result = await window.ostlerAPI.getConfig()
        if (result.ok) {
          setConfig(result.value)
        } else {
          setError(result.error)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t('common:useConfig.unknownError'))
      } finally {
        setLoading(false)
      }
    }
    loadConfig()
  }, [])

  const updateConfig = useCallback(async (updates: RendererConfigUpdate) => {
    setLoading(true)
    try {
      const result = await window.ostlerAPI.updateConfig(updates)
      if (result.ok) {
        setConfig(result.value)
        return true
      } else {
        setError(result.error)
        return false
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:useConfig.unknownError'))
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  return { config, loading, error, updateConfig }
}
