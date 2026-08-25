import { describe, expect, it } from 'vitest'
import { formatTimeInColumn, isAgedInColumn } from '@renderer/views/planning/card-aging'

describe('card aging', () => {
  it('formats time in a column from a fixed timestamp', () => {
    const now = Date.UTC(2026, 7, 25, 12)
    expect(formatTimeInColumn(now - 3 * 86400000, now)).toBe('3 days in column')
    expect(isAgedInColumn(now - 3 * 86400000, now)).toBe(true)
  })
})
