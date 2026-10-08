// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RENDERER_DEFAULT_CONFIG } from '../../fixtures/nexus-api'
import {
  HarnessSettingsPanel,
  NotificationSettingsPanel
} from '@renderer/views/settings/SettingsPanels'
import {
  CUSTOM_MODEL_VALUE,
  getModelOptions,
  normalizeModelForPreset
} from '@renderer/views/settings/model-options'

describe('settings model options', () => {
  it('normalizes OpenCode model prefixes and matches preset URLs with endpoint suffixes', () => {
    const baseUrl = 'https://opencode.ai/zen/go/v1/chat/completions/'

    expect(normalizeModelForPreset('opencode-go/gpt-5.6-luna', baseUrl)).toBe('gpt-5.6-luna')
    expect(getModelOptions('custom', baseUrl).some(({ value }) => value === 'gpt-5.6-luna')).toBe(
      true
    )
    expect(CUSTOM_MODEL_VALUE).toBe('__custom_model__')
  })
})

describe('extracted settings panels', () => {
  it('saves notification changes and disables dependent controls when notifications are off', () => {
    const saveConfig = vi.fn().mockResolvedValue(undefined)
    render(
      <NotificationSettingsPanel
        config={{
          ...RENDERER_DEFAULT_CONFIG,
          notifications: { ...RENDERER_DEFAULT_CONFIG.notifications, enabled: false }
        }}
        saveConfig={saveConfig}
      />
    )

    expect(screen.getByRole('checkbox', { name: 'Build Failures' })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable Notifications' }))
    expect(saveConfig).toHaveBeenCalledWith({ notifications: { enabled: true } })
  })

  it('keeps harness controls accessible and saves numeric range values', () => {
    const saveConfig = vi.fn().mockResolvedValue(undefined)
    render(<HarnessSettingsPanel config={RENDERER_DEFAULT_CONFIG} saveConfig={saveConfig} />)

    fireEvent.change(screen.getByRole('slider', { name: /State Poll Interval/ }), {
      target: { value: '12000' }
    })
    expect(saveConfig).toHaveBeenCalledWith({ harness: { pollIntervalMs: 12000 } })
    expect(screen.getByRole('spinbutton', { name: 'Harness API Port' })).toBeEnabled()
  })
})
