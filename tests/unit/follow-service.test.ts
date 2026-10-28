import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FollowService } from '../../electron/services/follow-service'
import { createMigratedDatabase } from '../helpers/database'

/** Following (prompt 15): automatic follows never undo a choice the person made. */
describe('following tasks', () => {
  let tempDir: string
  let follows: FollowService

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-follows-'))
    follows = new FollowService(await createMigratedDatabase(tempDir), () => 1000)
  })

  afterEach(() => {
    follows.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('follows a task automatically once', () => {
    expect(follows.isFollowing('t-1')).toBe(false)
    follows.autoFollow('p-1', 't-1')
    expect(follows.isFollowing('t-1')).toBe(true)
  })

  it('keeps an explicit unfollow: an automatic follow does not bring it back', () => {
    follows.autoFollow('p-1', 't-1')
    follows.unfollow('p-1', 't-1')
    expect(follows.isFollowing('t-1')).toBe(false)
    follows.autoFollow('p-1', 't-1')
    expect(follows.isFollowing('t-1')).toBe(false)
  })

  it('follows again when the person asks', () => {
    follows.unfollow('p-1', 't-1')
    follows.follow('p-1', 't-1')
    expect(follows.isFollowing('t-1')).toBe(true)
  })

  it('unfollowing a task never followed keeps the choice', () => {
    follows.unfollow('p-1', 't-2')
    follows.autoFollow('p-1', 't-2')
    expect(follows.isFollowing('t-2')).toBe(false)
  })

  it('says which of several tasks are followed', () => {
    follows.autoFollow('p-1', 't-1')
    follows.autoFollow('p-1', 't-2')
    follows.unfollow('p-1', 't-2')
    expect([...follows.followedIn(['t-1', 't-2', 't-3'])]).toEqual(['t-1'])
    expect(follows.followedIn([]).size).toBe(0)
  })
})
