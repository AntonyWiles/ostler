import { useState, useEffect, useCallback } from 'react';
import type { GitProjectState } from '@shared/nexus-api';

export function useGitState(projectId: string) {
  const [gitState, setGitState] = useState<GitProjectState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await window.nexusAPI.getGitState(projectId);
      if (result.ok) {
        setGitState(result.value);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 60000); // 1 minute interval
    return () => clearInterval(interval);
  }, [refresh]);

  return { gitState, loading, error, refresh };
}
