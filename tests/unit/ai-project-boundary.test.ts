import { describe, expect, it } from 'vitest'
import {
  assertDestinationProjectOutput,
  containsNexusSelfManagement
} from '../../electron/services/ai-project-boundary'
import { BRAND } from '../../src/shared/brand'

describe('AI destination-project boundary', () => {
  it('rejects Nexus self-management work', () => {
    expect(
      containsNexusSelfManagement('Improve agent session management and force-release UI')
    ).toBe(true)
    expect(() =>
      assertDestinationProjectOutput([{ title: 'Refactor the Nexus dashboard' }])
    ).toThrow(/Nexus itself/)
  })

  it('rejects every product name from the brand module, in any case', () => {
    for (const name of [BRAND.name, BRAND.fullName, BRAND.aiName]) {
      expect(containsNexusSelfManagement(`Improve ${name} onboarding`)).toBe(true)
      expect(containsNexusSelfManagement(`Improve ${name.toLowerCase()} onboarding`)).toBe(true)
    }
    expect(containsNexusSelfManagement('Rename the nexusable helper')).toBe(false)
  })

  it('allows destination-project product work', () => {
    expect(containsNexusSelfManagement('Add animal balloons to the product showcase')).toBe(false)
    expect(() => assertDestinationProjectOutput([{ title: 'Add checkout tests' }])).not.toThrow()
  })

  it('allows Nexus record citations when the proposed work is destination-project scope', () => {
    const suggestion = {
      title: 'Document the component suite',
      description: 'Add usage guidance for the destination project.',
      acceptanceCriteria: ['A component guide is present.'],
      rationale: 'This prioritizes the requested documentation work.',
      evidence: ['Nexus harness task 42 completed the preceding component work.']
    }

    expect(containsNexusSelfManagement(suggestion)).toBe(false)
    expect(() => assertDestinationProjectOutput([suggestion])).not.toThrow()
  })

  it('still rejects Nexus scope even when it has otherwise valid evidence', () => {
    expect(
      containsNexusSelfManagement({
        title: 'Improve the harness task queue',
        evidence: ['Nexus record: project activity']
      })
    ).toBe(true)
  })

  it('allows a phase that names Nexus only as out of scope', () => {
    const phase = {
      code: 'C1',
      name: 'Signal animation polish',
      outOfScope: ['Road or terrain redesign', 'Nexus or reporting tooling work']
    }

    expect(() => assertDestinationProjectOutput({ phases: [phase] })).not.toThrow()
  })
})
