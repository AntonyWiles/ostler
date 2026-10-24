import { useState } from 'react'
import type { PersonalSpaceState } from '@shared/ostler-api'
import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'
import { Button, InlineAlert, Spinner } from '../ui'
import { placeOf } from './place'
import './devices.css'

/**
 * Joining the personal space from this PC (people and devices, D16): ask, show the code the other
 * PC shows, wait for it to allow this PC, then wait for the first pull. Settings › Devices and the
 * welcome both show it; the caller decides what happens once `state.pulled` is true. The space is
 * looked for in OneDrive, Google Drive and Dropbox; the person can always choose its folder instead.
 */
export function JoinFromOtherDevice({
  state,
  onState
}: {
  state: PersonalSpaceState
  onState: (next: PersonalSpaceState) => void
}) {
  const [busy, setBusy] = useState<'join' | 'choose' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const join = async () => {
    setBusy('join')
    setError(null)
    const result = await window.ostlerAPI.requestPairing()
    setBusy(null)
    if (result.ok) onState(result.value)
    else setError(result.error)
  }

  // A null value means the person cancelled the picker.
  const choose = async () => {
    setBusy('choose')
    setError(null)
    const result = await window.ostlerAPI.choosePersonalSpace()
    setBusy(null)
    if (!result.ok) setError(result.error)
    else if (result.value) onState(result.value)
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

  const chooseButton = (
    <Button
      variant={state.folder ? 'ghost' : 'secondary'}
      loading={busy === 'choose'}
      disabled={busy !== null}
      onClick={() => void choose()}
    >
      {state.folder
        ? t('settings:devicesSection.chooseOtherSpaceFolder')
        : t('settings:devicesSection.chooseSpaceFolder')}
    </Button>
  )

  return (
    <div className="ostler-join-start">
      {error && (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      )}
      {state.folder ? (
        <>
          <p>{t('settings:devicesSection.foundIn', { place: placeOf(state.folder) })}</p>
          <div className="ostler-devices-actions">
            <Button loading={busy === 'join'} disabled={busy !== null} onClick={() => void join()}>
              {t('settings:devicesSection.setUpFromOther')}
            </Button>
            {chooseButton}
          </div>
        </>
      ) : (
        <>
          <p>{t('settings:devicesSection.notFoundYet', { brand: BRAND.name })}</p>
          {chooseButton}
        </>
      )}
    </div>
  )
}
