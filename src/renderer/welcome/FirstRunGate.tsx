import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { homePath, projectPath } from '../navigation/paths'
import { Welcome } from './Welcome'

/**
 * Shows the first-run welcome (P8.1) instead of the app while
 * `ui.firstRunCompleted` is false, and the app once it is finished or
 * skipped: in the new project's Overview, or on Home.
 */
export function FirstRunGate({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [state, setState] = useState<{ phase: 'loading' | 'welcome' | 'app'; version: string }>({
    phase: 'loading',
    version: ''
  })

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [config, version] = await Promise.all([
        window.nexusAPI.getConfig(),
        window.nexusAPI.getAppVersion()
      ])
      if (cancelled) return
      // If the config can't be read, the app shows its own error; never trap
      // someone in the welcome.
      const welcome = config.ok && !config.value.ui.firstRunCompleted
      setState({ phase: welcome ? 'welcome' : 'app', version: version.ok ? version.value : '' })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (state.phase === 'loading') return null
  if (state.phase === 'welcome') {
    return (
      <Welcome
        version={state.version}
        onDone={(projectId) => {
          navigate(projectId ? projectPath(projectId, 'overview') : homePath(), { replace: true })
          setState((current) => ({ ...current, phase: 'app' }))
        }}
      />
    )
  }
  return <>{children}</>
}
