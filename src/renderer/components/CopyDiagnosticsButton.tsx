import { useState } from 'react'

/** Copies redacted diagnostics (built in main) for a bug report. */
export function CopyDiagnosticsButton({ className = 'btn btn-secondary' }: { className?: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={async () => {
          const result = await window.nexusAPI.copyDiagnostics()
          setStatus(result.ok ? 'copied' : 'failed')
          setTimeout(() => setStatus('idle'), 2500)
        }}
      >
        {status === 'copied' ? 'Diagnostics copied' : 'Copy diagnostics'}
      </button>
      {status === 'failed' && (
        <span role="alert" className="nexus-error-boundary-note">
          Diagnostics could not be copied.
        </span>
      )}
    </>
  )
}
