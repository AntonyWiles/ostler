import { useState } from 'react'
import { Button } from '../ui'
import { Copy } from '../ui/icons'

/** Copies redacted diagnostics (built in main) for a bug report. */
export function CopyDiagnosticsButton() {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')

  return (
    <>
      <Button
        variant="secondary"
        icon={Copy}
        onClick={async () => {
          const result = await window.nexusAPI.copyDiagnostics()
          setStatus(result.ok ? 'copied' : 'failed')
          setTimeout(() => setStatus('idle'), 2500)
        }}
      >
        {status === 'copied' ? 'Diagnostics copied' : 'Copy diagnostics'}
      </Button>
      {status === 'failed' && (
        <span role="alert" className="nexus-error-boundary-note">
          Diagnostics could not be copied.
        </span>
      )}
    </>
  )
}
