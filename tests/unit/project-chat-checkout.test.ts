import { describe, expect, it } from 'vitest'
import { buildProjectChatAddendum } from '../../src/shared/nexus-ai-prompts'

const planning = { goals: [], milestones: [], workItems: [] }

describe('project chat: agent work and the checkout', () => {
  it('tells the chat how much merged agent work is waiting and where the owner gets it', () => {
    const prompt = buildProjectChatAddendum({
      projectName: 'Traffic',
      planning,
      commitsNotInCheckout: 12
    })
    expect(prompt).toContain('12 commits of merged agent work are in')
    expect(prompt).toContain('Copy into my checkout')
    expect(prompt).toContain('You cannot do any of this yourself')
  })

  it('says the checkout is up to date when nothing is waiting', () => {
    const prompt = buildProjectChatAddendum({
      projectName: 'Traffic',
      planning,
      commitsNotInCheckout: 0
    })
    expect(prompt).toContain('already has all the agent work')
  })

  it('leaves the section out when the count is unknown', () => {
    const prompt = buildProjectChatAddendum({
      projectName: 'Traffic',
      planning,
      commitsNotInCheckout: null
    })
    expect(prompt).not.toContain("Agent work and the owner's checkout")
  })
})

describe('project chat: the words it uses', () => {
  it('calls work items tasks when it writes to the owner, and keeps the block type', () => {
    const prompt = buildProjectChatAddendum({ projectName: 'Traffic', planning })
    expect(prompt).toContain('call work items "tasks"')
    expect(prompt).toContain('{"type":"work_item"')
  })
})
