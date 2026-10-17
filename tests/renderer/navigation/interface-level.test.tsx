// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RendererConfig } from '@shared/nexus-api'
import {
  InterfaceLevelProvider,
  levelStateFromConfig,
  useInterfaceLevel,
  useShown
} from '@renderer/navigation/interface-level'
import { installNexusApi, RENDERER_DEFAULT_CONFIG } from '../fixtures/nexus-api'

function config(level: unknown): RendererConfig {
  return {
    ...RENDERER_DEFAULT_CONFIG,
    ui: { ...RENDERER_DEFAULT_CONFIG.ui, interfaceLevel: level as 'standard' }
  }
}

let change: ((level: 'essentials' | 'standard' | 'everything') => Promise<boolean>) | null = null

function Probe() {
  const { level, setLevel } = useInterfaceLevel()
  change = setLevel
  const timeline = useShown('view:timeline')
  const dependencies = useShown('task:dependencies', true)
  return <p>{`level=${level} timeline=${timeline} dependencies=${dependencies}`}</p>
}

describe('the interface level in the renderer', () => {
  it('shows everything outside the provider, as before levels', () => {
    render(<Probe />)
    expect(screen.getByText('level=everything timeline=true dependencies=true')).toBeVisible()
  })

  it('reads the level from the config, and a damaged one as Everything', () => {
    expect(levelStateFromConfig(config('essentials')).level).toBe('essentials')
    expect(levelStateFromConfig(config('huge')).level).toBe('everything')
    expect(levelStateFromConfig({}).level).toBe('everything')
  })

  it('follows the config, and saves only ui.interfaceLevel when changed', async () => {
    const updateConfig = vi.fn(async () => ({ ok: true as const, value: config('standard') }))
    installNexusApi({
      getConfig: async () => ({ ok: true, value: config('essentials') }),
      updateConfig
    })
    render(
      <InterfaceLevelProvider>
        <Probe />
      </InterfaceLevelProvider>
    )
    expect(
      await screen.findByText('level=essentials timeline=false dependencies=true')
    ).toBeVisible()

    await act(async () => {
      await change?.('standard')
    })
    expect(updateConfig).toHaveBeenCalledWith({ ui: { interfaceLevel: 'standard' } })
    expect(screen.getByText('level=standard timeline=true dependencies=true')).toBeVisible()
  })
})
