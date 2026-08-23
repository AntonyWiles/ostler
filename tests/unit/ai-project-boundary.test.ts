import { describe, expect, it } from 'vitest'
import {
  assertDestinationProjectOutput,
  containsNexusSelfManagement
} from '../../electron/services/ai-project-boundary'

describe('AI destination-project boundary', () => {
  it('rejects Nexus self-management work', () => {
    expect(
      containsNexusSelfManagement('Improve agent session management and force-release UI')
    ).toBe(true)
    expect(() =>
      assertDestinationProjectOutput([{ title: 'Refactor the Nexus dashboard' }])
    ).toThrow(/Nexus itself/)
  })

  it('allows destination-project product work', () => {
    expect(containsNexusSelfManagement('Add animal balloons to the product showcase')).toBe(false)
    expect(() => assertDestinationProjectOutput([{ title: 'Add checkout tests' }])).not.toThrow()
  })
})
