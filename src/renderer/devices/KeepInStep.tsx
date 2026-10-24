import { useState } from 'react'
import type { SyncPlaceView } from '@shared/ostler-api'
import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'
import { Button, Radio, RadioGroup } from '../ui'
import { SYNC_PROVIDER_NAMES } from './place'
import './devices.css'

/** The radio value for a folder the person picks themselves. */
const ANOTHER = ''

/**
 * Turning on the personal space on the first PC: where it is kept. With no sync app found it goes
 * straight to the folder picker; otherwise it asks in place, the first sync app chosen, so nothing
 * is picked for the person without them seeing it. `onCreate` gets a place's folder, or undefined
 * for the picker.
 */
export function KeepInStep({
  places,
  busy,
  onCreate
}: {
  places: SyncPlaceView[]
  busy: boolean
  onCreate: (place: string | undefined) => void
}) {
  const [asking, setAsking] = useState(false)
  const [choice, setChoice] = useState<string>(places[0]?.folder ?? ANOTHER)
  // A place that went away while the question was open falls back to the first one there is.
  const chosen =
    choice === ANOTHER || places.some((place) => place.folder === choice)
      ? choice
      : (places[0]?.folder ?? ANOTHER)

  if (!asking || places.length === 0) {
    return (
      <Button
        variant="primary"
        loading={busy}
        disabled={busy}
        onClick={() => (places.length === 0 ? onCreate(undefined) : setAsking(true))}
      >
        {t('settings:devicesSection.keepButton')}
      </Button>
    )
  }

  return (
    <div className="ostler-keep-in-step">
      <RadioGroup legend={t('settings:devicesSection.whereToKeep', { brand: BRAND.name })}>
        {places.map((place) => (
          <Radio
            key={place.folder}
            name="ostler-keep-place"
            label={SYNC_PROVIDER_NAMES[place.provider]}
            hint={place.folder}
            checked={chosen === place.folder}
            disabled={busy}
            onChange={() => setChoice(place.folder)}
          />
        ))}
        <Radio
          name="ostler-keep-place"
          label={t('settings:devicesSection.anotherFolder')}
          hint={t('settings:devicesSection.anotherFolderHint')}
          checked={chosen === ANOTHER}
          disabled={busy}
          onChange={() => setChoice(ANOTHER)}
        />
      </RadioGroup>
      <div className="ostler-devices-actions">
        <Button
          variant="primary"
          loading={busy}
          disabled={busy}
          onClick={() => onCreate(chosen === ANOTHER ? undefined : chosen)}
        >
          {t('settings:devicesSection.keepHere')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
          {t('settings:devicesSection.cancel')}
        </Button>
      </div>
    </div>
  )
}
