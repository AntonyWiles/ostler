import React, { useEffect, useState } from 'react'
import type { DatabaseStats } from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import { formatBytes } from '../utils/format'
import { Eye, Icon, OctagonX, Pause, TriangleAlert } from '../ui/icons'
import './StatusBar.css'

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
        const { provider, model, hasApiKey } = configResult.value.ai
        setAi({ provider, model, configured: hasApiKey && Boolean(model) })
      }
    }
    void load()
    const timer = setInterval(() => void load(), 60_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  // Latched until the human resumes, so it is read once and then only changed
  // by the two buttons below rather than polled.
  const [halted, setHalted] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [stopNotice, setStopNotice] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getAIHaltState().then((result) => {
      if (result.ok) setHalted(result.value.halted)
    })
  }, [])

  useEffect(() => {
    if (!stopNotice) return
    const timer = setTimeout(() => setStopNotice(null), 8_000)
    return () => clearTimeout(timer)
  }, [stopNotice])

  const emergencyStop = async () => {
    setStopping(true)
    try {
      const result = await window.nexusAPI.emergencyStopAI()
      if (result.ok) {
        setHalted(true)
        const sessions = result.value.stoppedSessions ?? 0
        setStopNotice(
          `Stopped all AI requests and ${sessions} agent session${sessions === 1 ? '' : 's'}.`
        )
      } else {
        setStopNotice(`Emergency stop failed: ${result.error}`)
      }
    } finally {
      setStopping(false)
    }
  }

  const resumeAi = async () => {
    const result = await window.nexusAPI.resumeAI()
    if (result.ok) {
      setHalted(result.value.halted)
      setStopNotice(null)
    } else {
      setStopNotice(`Could not resume: ${result.error}`)
    }
  }

  const isWatching = watcherStatus?.running ?? false
  const watchedCount = watcherStatus?.projects.filter((entry) => entry.watching).length ?? 0
  const watcherErrors = watcherStatus?.projects.filter((entry) => entry.error) ?? []
  const eventCount = watcherStatus?.projects.reduce((sum, e) => sum + e.eventCount, 0) ?? 0
  // Configured, not reachable: proving reachability means a network round trip,
  // which is not something a footer should do on a timer.
  const aiConfigured = ai?.configured ?? false

  return (
    <footer className="nexus-statusbar tabular-nums">
      <div className="statusbar-left">
        <span title={projects.map((project) => project.name).join('\n')}>
          {watchedCount}/{projects.length} watched
        </span>
        {watcherErrors.length > 0 && (
          <span
            className="statusbar-alert"
            title={watcherErrors.map((entry) => `${entry.projectId}: ${entry.error}`).join('\n')}
          >
            <Icon icon={TriangleAlert} />
            {watcherErrors.length} watcher error{watcherErrors.length === 1 ? '' : 's'}
          </span>
        )}
        <span className="statusbar-hint">Ctrl+K commands</span>
      </div>
      <div className="statusbar-right">
        {stopNotice && (
          <span className="statusbar-stop-notice" role="status">
            {stopNotice}
          </span>
        )}
        {halted ? (
          <button
            type="button"
            className="statusbar-stop statusbar-stop--halted"
            onClick={() => void resumeAi()}
            title="AI is halted: no agent sessions will start automatically. Click to resume."
          >
            <Icon icon={OctagonX} />
            AI halted · Resume
          </button>
        ) : (
          <button
            type="button"
            className="statusbar-stop"
            disabled={stopping}
            onClick={() => void emergencyStop()}
            title="Emergency stop: cancel every AI request, end all running agent sessions, and hold automatic dispatch until you resume"
            aria-label="Emergency stop all AI activity"
          >
            <Icon icon={OctagonX} className="statusbar-stop-sign" />
            {stopping ? 'Stopping…' : 'Stop AI'}
          </button>
        )}
        <span
          className="statusbar-item"
          title={`${eventCount.toLocaleString()} events seen this session`}
        >
          <Icon icon={isWatching ? Eye : Pause} />
          {isWatching ? 'Watching' : 'Paused'}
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
