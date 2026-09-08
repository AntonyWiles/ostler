import React, { useEffect, useState } from 'react'
import type { DatabaseStats } from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import './StatusBar.css'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

/**
 * The app's persistent footer.
 *
 * Everything here is read from the running system. It previously rendered
 * "AI: ● ready" and "DB: 5 MB" as literal strings -- a status bar that reported
 * the same thing whether or not a provider was configured, and a database size
 * that was simply invented.
 */
export function StatusBar() {
  const { projects, watcherStatus } = useNexus()
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null)
  // Only the derived summary, never the config object: getConfig returns the
  // provider API key in the clear, and there is no reason to park it in a
  // second place just to render a model name.
  const [ai, setAi] = useState<{ provider: string; model: string; configured: boolean } | null>(
    null
  )

  // Polled rather than pushed: neither value has a change event, and both are
  // cheap local reads. A minute is well inside "how stale would I notice".
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const [statsResult, configResult] = await Promise.all([
        window.nexusAPI.getDatabaseStats(),
        window.nexusAPI.getConfig()
      ])
      if (cancelled) return
      if (statsResult.ok) setDbStats(statsResult.value)
      if (configResult.ok) {
        const { provider, model, apiKey } = configResult.value.ai
        setAi({ provider, model, configured: Boolean(apiKey && model) })
      }
    }
    void load()
    const timer = setInterval(() => void load(), 60_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  const isWatching = watcherStatus?.running ?? false
  const watchedCount = watcherStatus?.projects.filter((entry) => entry.watching).length ?? 0
  const watcherErrors = watcherStatus?.projects.filter((entry) => entry.error) ?? []
  const eventCount = watcherStatus?.projects.reduce((sum, e) => sum + e.eventCount, 0) ?? 0
  // Configured, not reachable: proving reachability means a network round trip,
  // which is not something a footer should do on a timer.
  const aiConfigured = ai?.configured ?? false

  return (
    <footer className="nexus-statusbar">
      <div className="statusbar-left">
        <span title={projects.map((project) => project.name).join('\n')}>
          {watchedCount}/{projects.length} watched
        </span>
        {watcherErrors.length > 0 && (
          <span
            className="statusbar-alert"
            title={watcherErrors.map((entry) => `${entry.projectId}: ${entry.error}`).join('\n')}
          >
            ▲ {watcherErrors.length} watcher error{watcherErrors.length === 1 ? '' : 's'}
          </span>
        )}
        <span className="statusbar-hint">Ctrl+K commands</span>
      </div>
      <div className="statusbar-right">
        <span title={`${eventCount.toLocaleString()} events seen this session`}>
          {isWatching ? '● watching' : '○ paused'}
        </span>
        <span
          title={
            aiConfigured
              ? `${ai?.provider} · ${ai?.model}`
              : 'No AI provider configured — set one in Settings › Ai'
          }
        >
          AI: {aiConfigured ? (ai?.model ?? 'configured') : 'not configured'}
        </span>
        <span
          title={
            dbStats
              ? `${dbStats.watchEventCount.toLocaleString()} watch · ` +
                `${dbStats.gitEventCount.toLocaleString()} git · ` +
                `${dbStats.harnessEventCount.toLocaleString()} harness events`
              : undefined
          }
        >
          DB: {dbStats ? formatBytes(dbStats.sizeBytes) : '—'}
        </span>
      </div>
    </footer>
  )
}
