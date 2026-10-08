import { describe, expect, it } from 'vitest'
import { plural } from '../../src/shared/plural'

describe('plural', () => {
  it('writes the singular for one and the plural otherwise', () => {
    expect(plural(1, 'task')).toBe('1 task')
    expect(plural(0, 'task')).toBe('0 tasks')
    expect(plural(3, 'entry', 'entries')).toBe('3 entries')
  })
})
