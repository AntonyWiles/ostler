import { useState } from 'react'
import type { PersonalSpaceState } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { Button, InlineAlert, Spinner } from '../ui'

/**
 * Joining the personal space from this PC (people and devices, D16): ask, show the code the other
 * PC shows, wait for it to allow this PC, then wait for the first pull. Settings › Devices and the
 * welcome both show it; the caller decides what happens once `state.pulled` is true.
 */
export function JoinFromOtherDevice({
  state,
  onState
}: {
  state: PersonalSpaceState
  onState: (next: PersonalSpaceState) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const join = async () => {
    setBusy(true)
    setError(null)
    const result = await window.ostlerAPI.requestPairing()
    setBusy(false)
    if (result.ok) onState(result.value)
    else setError(result.error)
  }

  if (state.on) {
    if (state.pulled) return null
    return <Spinner label={t('settings:devicesSection.gettingProjects')} />
  }

  if (state.waitingForApproval) {
    return (
      <div className="ostler-join-waiting">
        <p>
          {t('settings:devicesSection.waitingApproval', {
            name: state.thisDeviceName,
            code: state.joinCode ?? ''
          })}
        </p>
        <Spinner label={t('settings:devicesSection.waitingForOther')} />
      </div>
    )
  }

  return (
    <div className="ostler-join-start">
      {error && (
        <InlineAlert tone="danger">
          <p>{error}</p>
          <Button loading={busy} disabled={busy} onClick={() => void join()}>
            {t('settings:devicesSection.lookAgain')}
          </Button>
        </InlineAlert>
      )}
      {!error && (
        <Button loading={busy} disabled={busy} onClick={() => void join()}>
          {t('settings:devicesSection.setUpFromOther')}
        </Button>
      )}
    </div>
  )
}
