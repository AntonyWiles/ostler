import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EventDatabase } from '../../electron/services/event-database'

const databases: EventDatabase[] = []

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

describe('agent conversation report history', () => {
  it('keeps generated reports and stores annotations against a specific report', () => {
    const database = new EventDatabase(
      path.join(os.tmpdir(), `nexus-report-history-${Date.now()}-${Math.random()}.db`)
    )
    databases.push(database)
    const saved = database.saveAgentConversationReport({
      projectId: 'project-one',
      generatedAt: new Date().toISOString(),
      provider: 'openai',
      model: 'gpt-test',
      sourceConversationCount: 2,
      summary: 'A report',
      decisions: [],
      openQuestions: [],
      suggestedTasks: [],
      warnings: []
    })

    expect(saved.reportId).toEqual(expect.any(String))
    const annotation = database.saveAgentConversationReportAnnotation(
      'project-one',
      saved.reportId as string,
      'Please clarify the decision.',
      'The decision needs more evidence.'
    )
    const history = database.getAgentConversationReportHistory('project-one')

    expect(annotation).toMatchObject({
      reportId: saved.reportId,
      text: 'Please clarify the decision.',
      aiResponse: 'The decision needs more evidence.'
    })
    expect(history).toHaveLength(1)
    expect(history[0].report).toMatchObject({ reportId: saved.reportId, summary: 'A report' })
    expect(history[0].annotations).toEqual([annotation])
  })

  it('deletes a report with its annotations and promotes the next newest report', () => {
    const database = new EventDatabase(
      path.join(os.tmpdir(), `nexus-report-delete-${Date.now()}-${Math.random()}.db`)
    )
    databases.push(database)
    const first = database.saveAgentConversationReport({
      projectId: 'project-one',
      generatedAt: '2026-01-01T00:00:00.000Z',
      provider: 'openai',
      model: 'gpt-test',
      sourceConversationCount: 1,
      summary: 'First report',
      decisions: [],
      openQuestions: [],
      suggestedTasks: [],
      warnings: []
    })
    const second = database.saveAgentConversationReport({
      projectId: 'project-one',
      generatedAt: '2026-01-02T00:00:00.000Z',
      provider: 'openai',
      model: 'gpt-test',
      sourceConversationCount: 1,
      summary: 'Second report',
      decisions: [],
      openQuestions: [],
      suggestedTasks: [],
      warnings: []
    })
    database.saveAgentConversationReportAnnotation(
      'project-one',
      second.reportId as string,
      'Remove this annotation too.',
      null
    )

    database.deleteAgentConversationReport('project-one', second.reportId as string)

    expect(database.getAgentConversationReport('project-one')?.summary).toBe('First report')
    expect(database.getAgentConversationReportHistory('project-one')).toHaveLength(1)
    expect(database.getAgentConversationReportHistory('project-one')[0].report.reportId).toBe(
      first.reportId
    )

    database.deleteAgentConversationReport('project-one', first.reportId as string)
    expect(database.getAgentConversationReport('project-one')).toBeNull()
    expect(database.getAgentConversationReportHistory('project-one')).toHaveLength(0)
  })
})
