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
})
