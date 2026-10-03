import { describe, expect, it } from 'vitest'
import { reportHasBlockers } from '../../electron/services/harness/report-rules'

describe('reportHasBlockers', () => {
  it('treats empty, none and n/a, with or without a trailing note, as no blockers', () => {
    for (const text of [
      '',
      '  ',
      'None',
      'none.',
      'N/A',
      'No blockers',
      'None. Assumption recorded: x'
    ])
      expect(reportHasBlockers(text)).toBe(false)
    expect(reportHasBlockers(undefined)).toBe(false)
  })
  it('treats anything else as a blocker', () => {
    expect(reportHasBlockers('BLOCKED: docs/baseline/visual-audit.md does not exist')).toBe(true)
    expect(reportHasBlockers('Nonexistent prerequisite file')).toBe(true)
  })
})
