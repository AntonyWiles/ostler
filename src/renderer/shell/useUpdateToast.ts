import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUpdateState } from '../hooks/useUpdateState'
import { settingsPath } from '../navigation/paths'
import { useToast } from '../ui'

/**
 * "Update ready. Restart to update" once per downloaded version (P10.1). The
 * Inbox has its own item. Restart happens only from the toast's button or
 * Settings › About; with agents working, the button opens About, where
 * "Restart when agents finish" is.
 */
export function useUpdateToast(): void {
  const { state } = useUpdateState()
  const { toast } = useToast()
  const navigate = useNavigate()
  const shown = useRef<string | null>(null)

  useEffect(() => {
    if (state?.status !== 'ready' || shown.current === state.version) return
    shown.current = state.version
    const agentsWorking = state.agentsRunning > 0
    toast({
      title: 'Update ready. Restart to update',
      body: agentsWorking
        ? 'Agents are working. You can restart when they finish.'
        : `Version ${state.version} installs when you restart.`,
      tone: 'info',
      action: agentsWorking
        ? { label: 'Restart options', onClick: () => navigate(settingsPath('about')) }
        : {
            label: 'Restart now',
            onClick: () => window.nexusAPI.restartToUpdate('now')
          }
    })
  }, [state, toast, navigate])
}
