import { describe, expect, it } from 'vitest'
import { deepLinkFor, findDeepLinkArgument, parseDeepLink } from '../../src/shared/deep-link'

const SCHEME = 'nexus-dashboard'
const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e'
const TASK = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const VIEWS = ['overview', 'board', 'list', 'agents']
const isView = (view: string) => VIEWS.includes(view)
const parse = (raw: unknown) => parseDeepLink(raw, SCHEME, isView)

describe('parseDeepLink', () => {
  it('accepts the five shapes', () => {
    expect(parse('nexus-dashboard://inbox')).toEqual({ ok: true, request: { kind: 'inbox' } })
    expect(parse('nexus-dashboard://weekly-review')).toEqual({
      ok: true,
      request: { kind: 'weekly-review' }
    })
    expect(deepLinkFor({ kind: 'weekly-review' }, SCHEME)).toBe('nexus-dashboard://weekly-review')
    expect(parse('nexus-dashboard://weekly-review/extra').ok).toBe(false)
    expect(parse('nexus-dashboard://quick-add')).toEqual({
      ok: true,
      request: { kind: 'quick-add' }
    })
    expect(parse(`nexus-dashboard://task/${PROJECT}/${TASK}`)).toEqual({
      ok: true,
      request: { kind: 'task', projectId: PROJECT, taskId: TASK }
    })
    expect(parse(`nexus-dashboard://project/${PROJECT}/board`)).toEqual({
      ok: true,
      request: { kind: 'project', projectId: PROJECT, view: 'board' }
    })
  })

  it('tolerates the trailing slash and scheme case Windows may pass', () => {
    expect(parse('nexus-dashboard://inbox/')).toMatchObject({ ok: true })
    expect(parse('NEXUS-DASHBOARD://inbox')).toMatchObject({ ok: true })
  })

  it('round-trips every link Nexus makes', () => {
    for (const request of [
      { kind: 'inbox' as const },
      { kind: 'quick-add' as const },
      { kind: 'task' as const, projectId: PROJECT, taskId: TASK },
      { kind: 'project' as const, projectId: PROJECT, view: 'list' }
    ]) {
      expect(parse(deepLinkFor(request, SCHEME))).toEqual({ ok: true, request })
    }
  })

  it('rejects malformed links', () => {
    for (const raw of [
      undefined,
      42,
      '',
      'nexus-dashboard:inbox',
      'nexus-dashboard://',
      'nexus-dashboard://inbox/extra',
      'nexus-dashboard://task',
      `nexus-dashboard://task/${PROJECT}`,
      `nexus-dashboard://task/${PROJECT}/${TASK}/more`,
      'nexus-dashboard://task/not-an-id/also-not',
      `nexus-dashboard://task/${PROJECT}/123`,
      `nexus-dashboard://project/${PROJECT}`,
      'nexus-dashboard://settings',
      'https://example.com/inbox',
      'other-app://inbox'
    ]) {
      expect(parse(raw).ok, String(raw)).toBe(false)
    }
  })

  it('rejects a view the registry does not know', () => {
    expect(parse(`nexus-dashboard://project/${PROJECT}/secret`)).toEqual({
      ok: false,
      reason: 'unknown view'
    })
  })

  it('rejects injection attempts', () => {
    for (const raw of [
      `nexus-dashboard://task/${PROJECT}/..%2F..%2Fwindows`,
      'nexus-dashboard://task/../../etc/passwd',
      'nexus-dashboard://inbox?delete=all',
      'nexus-dashboard://inbox#x',
      'nexus-dashboard://inbox%00',
      `nexus-dashboard://project/${PROJECT}/board?remove=1`,
      `nexus-dashboard://project/${PROJECT}/C:/Windows`,
      'nexus-dashboard://inbox" --inspect "',
      'nexus-dashboard://inbox\nnexus-dashboard://quick-add',
      `nexus-dashboard://${'a/'.repeat(200)}`
    ]) {
      expect(parse(raw).ok, raw).toBe(false)
    }
  })
})

describe('findDeepLinkArgument', () => {
  it("finds the link among a launch's arguments", () => {
    expect(findDeepLinkArgument(['nexus.exe', '--hidden', 'nexus-dashboard://inbox'], SCHEME)).toBe(
      'nexus-dashboard://inbox'
    )
    expect(findDeepLinkArgument(['nexus.exe', '.'], SCHEME)).toBeNull()
  })
})

describe('item links (N4.4a)', () => {
  it('accepts milestone, decision and Library links, and round-trips them', () => {
    for (const kind of ['milestone', 'decision', 'library'] as const) {
      const raw = `nexus-dashboard://${kind}/${PROJECT}/${TASK}`
      expect(parse(raw)).toEqual({ ok: true, request: { kind, projectId: PROJECT, id: TASK } })
      expect(deepLinkFor({ kind, projectId: PROJECT, id: TASK }, SCHEME)).toBe(raw)
    }
  })

  it('refuses everything else about them', () => {
    for (const raw of [
      `nexus-dashboard://milestone/${PROJECT}/${TASK}?edit=1`,
      `nexus-dashboard://decision/${PROJECT}/${TASK}#top`,
      `nexus-dashboard://library/${PROJECT}/not-an-id`,
      `nexus-dashboard://library/bad/${TASK}`,
      `nexus-dashboard://library/${PROJECT}`,
      `nexus-dashboard://library/${PROJECT}/${TASK}/extra`,
      `nexus-dashboard://goal/${PROJECT}/${TASK}`,
      `nexus-dashboard://comment/${PROJECT}/${TASK}`,
      `nexus-dashboard://milestone/${PROJECT}/${TASK}/${'a'.repeat(120)}`,
      `other-scheme://library/${PROJECT}/${TASK}`
    ]) {
      expect(parse(raw).ok, raw).toBe(false)
    }
  })
})
