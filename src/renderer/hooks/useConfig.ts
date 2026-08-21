import { useState, useEffect, useCallback } from 'react';
import type { NexusConfig } from '@shared/nexus-api';

export function useConfig() {
  const [config, setConfig] = useState<NexusConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadConfig = async () => {
      setLoading(true);
      try {
        const result = await window.nexusAPI.getConfig();
        if (result.ok) {
          setConfig(result.value);
        } else {
          setError(result.error);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        setLoading(false);
      }
    };
    loadConfig();
  }, []);

  const updateConfig = useCallback(async (updates: Partial<NexusConfig>) => {
    setLoading(true);
    try {
      const result = await window.nexusAPI.updateConfig(updates);
      if (result.ok) {
        setConfig(result.value);
        return true;
      } else {
        setError(result.error);
        return false;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  return { config, loading, error, updateConfig };
}
