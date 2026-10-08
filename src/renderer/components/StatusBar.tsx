import { useEffect, useState } from 'react'
import { plural } from '@shared/plural'
import { useFeatures } from '../navigation/features'
import { useAgentActivity } from '../shell/AgentActivity'
import { Bot, Icon, OctagonX, Sparkles } from '../ui/icons'
import './StatusBar.css'

/**
 * The app's footer: background activity only (information-architecture.md,
 * "Navigation model"). Agents running, Nexus AI busy, and Stop all AI while
 * AI or agents are on. The watcher, database size and AI setup live in
 * Settings.
 */
export function StatusBar() {
  const features = useFeatures()
  const activity = useAgentActivity()
  const [activeRequests, setActiveRequests] = useState(0)
  // Latched until the human resumes, so it is read once and then only changed
  // by the two buttons below rather than polled.
  const [halted, setHalted] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [stopNotice, setStopNotice] = useState<string | null>(null)

  useEffect(() => {
    void window.nexusAPI.getAIHaltState().then((result) => {
      if (!result.ok) return
      setHalted(result.value.halted)
      setActiveRequests(result.value.activeRequests ?? 0)
    })
    // Main pushes 'ai' whenever a model request starts or finishes.
    return window.nexusAPI.onProjectStateChange((update) => {
      if (update.field !== 'ai') return
      const data = update.data as { activeRequests?: number; halted?: boolean } | null
      setActiveRequests(data?.activeRequests ?? 0)
      // The tray's Stop all AI (P8.2) halts too.
      if (data?.halted !== undefined) setHalted(data.halted)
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
        setStopNotice(`Stopped all AI requests and ${plural(sessions, 'agent run')}.`)
      } else {
        setStopNotice(`Couldn't stop all AI: ${result.error}. Try again.`)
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

  const showStop = features.ai || features.agents

  return (
    <footer className="nexus-statusbar tabular-nums">
      <div className="statusbar-left" role="status" aria-live="polite">
        {features.agents && activity.running > 0 && (
          <span className="statusbar-item">
            <Icon icon={Bot} />
            {activity.running} agent{activity.running === 1 ? '' : 's'} running
          </span>
        )}
        {activeRequests > 0 && (
          <span className="statusbar-item">
            <Icon icon={Sparkles} />
            AI busy
          </span>
        )}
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
            title="AI is stopped: no agent runs start automatically. Click to resume."
          >
            <Icon icon={OctagonX} />
            AI stopped · Resume
          </button>
        ) : (
          showStop && (
            <button
              type="button"
              className="statusbar-stop"
              disabled={stopping}
              onClick={() => void emergencyStop()}
              title="Cancel every AI request, stop all running agents, and hold queued tasks until you resume"
            >
              <Icon icon={OctagonX} className="statusbar-stop-sign" />
              {stopping ? 'Stopping…' : 'Stop all AI'}
            </button>
          )
        )}
      </div>
    </footer>
  )
}
