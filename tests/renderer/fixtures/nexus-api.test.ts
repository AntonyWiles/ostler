// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { installNexusApi } from './nexus-api'

describe('installNexusApi', () => {
  it('answers an unmocked method with a "not mocked" failure', async () => {
    const api = installNexusApi()

    await expect(api.getPlanningGoals('p1')).resolves.toEqual({
      ok: false,
      error: 'nexusAPI.getPlanningGoals is not mocked in this test'
    })
    expect(window.nexusAPI).toBe(api)
  })

  it('gives every subscription a no-op unsubscribe', () => {
    const unsubscribe = installNexusApi().onProjectStateChange(() => {})

    expect(typeof unsubscribe).toBe('function')
    expect(() => unsubscribe()).not.toThrow()
  })

  it('uses an override when one is given', async () => {
    const api = installNexusApi({ getPlanningGoals: async () => ({ ok: true, value: [] }) })

    await expect(api.getPlanningGoals('p1')).resolves.toEqual({ ok: true, value: [] })
  })
})
