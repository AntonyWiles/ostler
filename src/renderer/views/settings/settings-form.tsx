import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { NumberField, Section, type NumberFieldProps } from '../../ui'
import { t } from '@shared/i18n'

/**
 * What every settings section shares: the config, one queued save through
 * `UPDATE_CONFIG`, and the "Saved" confirmation in the page header.
 */
export interface SettingsApi {
  config: RendererConfig
  /** Saves at once and shows "Saved", or the error. Resolves either way. */
  saveConfig(updates: RendererConfigUpdate): Promise<void>
  /** Replaces the config with one main returned from another call. */
  setConfig(config: RendererConfig): void
  /** Shows "Saved" after a change made through another call. */
  markSaved(): void
  /** Shows an error in the page header; null clears it. */
  setError(error: string | null): void
}

const SettingsContext = createContext<SettingsApi | null>(null)

export const SettingsProvider = SettingsContext.Provider

export function useSettings(): SettingsApi {
  const api = useContext(SettingsContext)
  if (!api) throw new Error(t('settings:settingsForm.usesettingsUsedOutsideSettingsview'))
  return api
}

/** A titled group of settings rows inside a section. */
export function SettingsGroup({
  title,
  description,
  actions,
  children
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <Section
      title={title}
      description={description}
      actions={actions}
      headingLevel={3}
      className="nexus-settings-group"
    >
      <div className="nexus-settings-rows">{children}</div>
    </Section>
  )
}

/**
 * A number saved when the field loses focus or Enter is pressed, not on every
 * keystroke: ports restart servers and intervals restart timers.
 */
export function CommittedNumberField({
  value,
  onCommit,
  ...rest
}: Omit<NumberFieldProps, 'value' | 'onChange'> & {
  value: number
  onCommit(value: number): void
}) {
  const [draft, setDraft] = useState<number | null>(value)
  useEffect(() => setDraft(value), [value])
  const commit = (next: number | null) => {
    if (next === null || next === value) {
      setDraft(value)
      return
    }
    const clamped = Math.min(rest.max ?? Infinity, Math.max(rest.min ?? -Infinity, next))
    onCommit(clamped)
  }
  return (
    <NumberField
      {...rest}
      value={draft}
      onChange={setDraft}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit(draft)
      }}
    />
  )
}
