// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AIModelEffortSupport, RendererConfig } from '@shared/nexus-api'
import { EffortField } from '@renderer/views/settings/sections/AiSection'
import { SettingsProvider } from '@renderer/views/settings/settings-form'
import { installNexusApi, RENDERER_DEFAULT_CONFIG } from '../../fixtures/nexus-api'

let saveConfig: ReturnType<typeof vi.fn>

function renderField(config: RendererConfig, support: AIModelEffortSupport | string) {
  const getAIModelEffortSupport = vi.fn(async () =>
    typeof support === 'string'
      ? { ok: false as const, error: support }
      : { ok: true as const, value: support }
  )
  installNexusApi({ getAIModelEffortSupport })
  render(
    <SettingsProvider
      value={{
        config,
        saveConfig,
        setConfig: () => undefined,
        markSaved: () => undefined,
        setError: () => undefined
      }}
    >
      <EffortField config={config} />
    </SettingsProvider>
  )
  return getAIModelEffortSupport
}

const option = (name: string) => screen.getByRole('option', { name }) as HTMLOptionElement

describe('EffortField', () => {
  let config: RendererConfig
  beforeEach(() => {
    config = structuredClone(RENDERER_DEFAULT_CONFIG)
    saveConfig = vi.fn(async () => undefined)
  })

  it('offers only the levels the provider named and greys out the rest', async () => {
    config.ai.model = 'model-a'
    renderField(config, { model: 'model-a', levels: ['low', 'medium', 'high'], source: 'listing' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Effort' })).toBeEnabled())
    expect(option('Low').disabled).toBe(false)
    expect(option('High').disabled).toBe(false)
    expect(option('Extra high').disabled).toBe(true)
    expect(option('Max').disabled).toBe(true)
  })

  it('greys the whole field out for a model with no effort setting', async () => {
    config.ai.model = 'model-b'
    renderField(config, { model: 'model-b', levels: [], source: 'listing' })
    expect(
      await screen.findByText('model-b has no effort setting, according to its provider.')
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeDisabled()
  })

  it('clears a saved level the new model does not take', async () => {
    config.ai.model = 'model-c'
    config.ai.effort = 'max'
    renderField(config, { model: 'model-c', levels: ['low'], source: 'test' })
    await waitFor(() => expect(saveConfig).toHaveBeenCalledWith({ ai: { effort: '' } }))
  })

  it('stays greyed out and says why when the check fails', async () => {
    config.ai.model = 'model-d'
    renderField(config, 'bad key')
    expect(
      await screen.findByText(/Couldn't check which levels model-d takes: bad key/)
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })
})
