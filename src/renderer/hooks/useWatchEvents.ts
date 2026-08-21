import { useState, useEffect, useCallback } from 'react';
import type { WatchEvent } from '@shared/nexus-api';

export function useWatchEvents(projectId?: string) {
  const [events, setEvents] = useState<WatchEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.nexusAPI.getRecentEvents({ projectId, limit: 200 });
      if (res.ok) {
        setEvents(res.value);
      } else {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchEvents();
    const interval = setInterval(fetchEvents, 30000);

    const cleanup = window.nexusAPI.onWatchEvent((event) => {
      if (projectId && event.projectId !== projectId) return;
      setEvents((prev) => [event, ...prev].slice(0, 200));
    });

    return () => {
      clearInterval(interval);
      cleanup();
    };
  }, [fetchEvents, projectId]);

  return { events, loading, error };
}
