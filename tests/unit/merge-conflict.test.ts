import { describe, expect, it } from 'vitest'
import {
  MergeConflictRefusal,
  mergeConflictApiMessage,
  mergeConflictMessage,
  parseUnmergedStatus,
  type MergeConflict,
  type MergeConflictFile
} from '../../src/shared/merge-conflict'
import { splitErrorDetails } from '../../src/shared/error-details'
import { isRefusal } from '../../src/shared/refusal'

const details =
  'Agent branch "nexus/session/ebcaedfa-1", Nexus copy branch "nexus/control". CONFLICTS'
const conflict = (files: MergeConflictFile[]): MergeConflict => ({ files, details })
const many = (count: number): MergeConflictFile[] =>
  Array.from({ length: count }, (_, index) => ({
    path: `src/file-${String(index + 1).padStart(2, '0')}.ts`,
    change: 'both' as const
  }))

describe('parseUnmergedStatus', () => {
  it('reads unmerged entries and which side changed them, ignoring the rest', () => {
    const porcelain = [
      'UU README.md',
      'M  merged.ts',
      'UD gone.ts',
      'DU kept.ts',
      'AA new file.ts',
      ''
    ]
    expect(parseUnmergedStatus(porcelain.join('\0'))).toEqual([
      { path: 'gone.ts', change: 'agentDeleted' },
      { path: 'kept.ts', change: 'copyDeleted' },
      { path: 'new file.ts', change: 'bothAdded' },
      { path: 'README.md', change: 'both' }
    ])
  })
})

describe('mergeConflictMessage', () => {
  it('names one file, says nothing changed and gives the choices', () => {
    const { message, details: shown } = splitErrorDetails(
      mergeConflictMessage(conflict([{ path: 'README.md', change: 'both' }]))
    )
    expect(message).toContain('1 file conflicts')
    expect(message).toContain('README.md (changed on both sides)')
    expect(message).toContain('Nothing was changed')
    expect(message).toContain('Discard changes')
    expect(message).toContain('Resolve conflicts…')
    expect(message).not.toMatch(/nexus\/session|nexus\/control|ebcaedfa|control repository/)
    expect(shown).toContain('nexus/session/ebcaedfa-1')
  })

  it('names every file when there are ten or fewer', () => {
    const { message } = splitErrorDetails(mergeConflictMessage(conflict(many(10))))
    expect(message).toContain('10 files conflict')
    expect(message).toContain('src/file-10.ts')
    expect(message).not.toContain('more')
  })

  it('names the first ten, then how many more', () => {
    const { message } = splitErrorDetails(mergeConflictMessage(conflict(many(14))))
    expect(message).toContain('14 files conflict')
    expect(message).toContain('src/file-10.ts')
    expect(message).not.toContain('src/file-11.ts')
    expect(message).toContain('and 4 more')
  })

  it('is a refusal that carries the data', () => {
    const error = new MergeConflictRefusal(conflict(many(2)))
    expect(isRefusal(error)).toBe(true)
    expect(error.conflict.files).toHaveLength(2)
  })
})

describe('mergeConflictApiMessage', () => {
  it('lists the files in English, without branch names', () => {
    const text = mergeConflictApiMessage(conflict(many(12)))
    expect(text).toContain('12 files conflict')
    expect(text).toContain('src/file-01.ts (changed on both sides)')
    expect(text).toContain('and 2 more')
    expect(text).not.toContain('nexus/')
  })
})
