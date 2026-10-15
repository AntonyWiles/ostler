import { describe, expect, it } from 'vitest'
import {
  myWeekHashPath,
  parseMyWeekHash,
  parsePrintHash,
  printHashPath
} from '../../src/shared/print-route'

describe('the my-week print route', () => {
  it('round trips the local date', () => {
    expect(myWeekHashPath('2026-10-15')).toBe('/print/my-week?today=2026-10-15')
    expect(parseMyWeekHash(myWeekHashPath('2026-10-15'))).toEqual({ today: '2026-10-15' })
  })

  it('refuses anything else', () => {
    expect(() => myWeekHashPath('15/10/2026')).toThrow()
    expect(() => myWeekHashPath(undefined as unknown as string)).toThrow()
    expect(parseMyWeekHash('/print/my-week')).toBeNull()
    expect(parseMyWeekHash('/print/my-week?today=2026-02-31')).toBeNull()
    expect(parseMyWeekHash('/print/my-week?today=2026-10-15&x=1')).toBeNull()
    expect(parseMyWeekHash('/print/p1/list')).toBeNull()
    expect(parseMyWeekHash('/projects/p1/list')).toBeNull()
    expect(parsePrintHash(myWeekHashPath('2026-10-15'))).toBeNull()
  })

  it('leaves a project route as it was', () => {
    expect(parsePrintHash(printHashPath('my-week', { view: 'list' }))).toEqual({
      projectId: 'my-week',
      view: 'list',
      config: null
    })
    expect(parseMyWeekHash(printHashPath('p1', { view: 'timeline' }))).toBeNull()
  })
})
