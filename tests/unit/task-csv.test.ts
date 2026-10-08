import { describe, expect, it } from 'vitest'
import type { PlanningWorkItem } from '../../src/shared/nexus-api'
import { csvField, tasksToCsv, TASK_CSV_COLUMNS } from '../../src/shared/export/task-csv'
import { analyzeCsv, decodeCsv } from '../../src/shared/import/csv-import'

function task(fields: Partial<PlanningWorkItem>): PlanningWorkItem {
  return {
    id: 't1',
    projectId: 'p1',
    milestoneId: null,
    title: 'Task',
    description: '',
    status: 'backlog',
    priority: 'medium',
    labels: [],
    acceptanceCriteria: [],
    dependencyIds: [],
    targetDate: null,
    startDate: null,
    assigneeId: null,
    estimate: null,
    checkedCriteria: [],
    origin: 'human',
    linkedHarnessTaskId: null,
    autoQueue: false,
    parentWorkItemId: null,
    taskCode: '',
    phaseCode: '',
    phaseName: '',
    subtaskPhaseNumber: null,
    subtaskPhaseName: '',
    verificationStatus: 'unverified',
    verifiedBy: null,
    verifiedAt: null,
    verificationNotes: '',
    createdAt: new Date(2026, 9, 1, 9, 5).getTime(),
    updatedAt: new Date(2026, 9, 2, 14, 30).getTime(),
    archivedAt: null,
    deletedAt: null,
    ...fields
  }
}

const context = {
  personName: (id: string) => (id === 'p-ana' ? 'Ana Lima' : null),
  milestoneName: (id: string) => (id === 'm1' ? 'Beta' : null),
  commentCount: (id: string) => (id === 't1' ? 2 : 0),
  estimateUnit: 'points' as const
}

describe('CSV export', () => {
  it('starts with a BOM and ends every record with CRLF', () => {
    const text = tasksToCsv([task({})], ['title', 'status'], context)
    expect(text.startsWith('\ufeffTitle,Status\r\n')).toBe(true)
    expect(text).toBe('\ufeffTitle,Status\r\nTask,Backlog\r\n')
  })

  it('quotes per RFC 4180: commas, semicolons, quotes and new lines', () => {
    expect(csvField('plain')).toBe('plain')
    expect(csvField('a, b')).toBe('"a, b"')
    expect(csvField('a; b')).toBe('"a; b"')
    expect(csvField('say "hi"')).toBe('"say ""hi"""')
    expect(csvField('two\nlines')).toBe('"two\nlines"')
    expect(csvField('café')).toBe('café')
  })

  it('never lets a cell run as a spreadsheet formula', () => {
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvField('@cmd')).toBe("'@cmd")
    expect(csvField('-3')).toBe('-3')
    expect(csvField('-2+3')).toBe("'-2+3")
  })

  it('writes every column as the List shows it', () => {
    const text = tasksToCsv(
      [
        task({
          title: 'Plan, then do',
          description: 'Line one\nLine two',
          status: 'active',
          priority: 'high',
          assigneeId: 'p-ana',
          startDate: '2026-10-01',
          targetDate: '2026-10-20',
          estimate: 3,
          milestoneId: 'm1',
          labels: ['design', 'web'],
          acceptanceCriteria: ['Draft', 'Review'],
          checkedCriteria: ['Draft']
        })
      ],
      TASK_CSV_COLUMNS,
      context
    )
    const [header, row] = text.slice(1).split('\r\n')
    expect(header).toBe(
      'Title,Description,Status,Priority,Assignee,Start,Due,Estimate (points),Milestone,Labels,Checklist,Comments,Updated,Created'
    )
    expect(row).toBe(
      '"Plan, then do","Line one\nLine two",In progress,High,Ana Lima,2026-10-01,2026-10-20,3,Beta,"design; web","[x] Draft\n[ ] Review",2,2026-10-02 14:30,2026-10-01 09:05'
    )
  })

  it('reads back through the CSV import', () => {
    const text = tasksToCsv(
      [
        task({
          title: 'Café, opening',
          status: 'review',
          priority: 'critical',
          targetDate: '2026-10-20',
          labels: ['a', 'b'],
          acceptanceCriteria: ['One', 'Two'],
          checkedCriteria: ['Two'],
          estimate: 2.5
        })
      ],
      TASK_CSV_COLUMNS,
      context
    )
    const decoded = decodeCsv(new TextEncoder().encode(text))
    const { plan } = analyzeCsv(decoded, {}, { milestones: [], people: [] }, 'en-GB')
    expect(plan.tasks[0]).toMatchObject({
      title: 'Café, opening',
      status: 'review',
      priority: 'critical',
      dueDate: '2026-10-20',
      labels: ['a', 'b'],
      estimate: 2.5,
      checklist: [
        { text: 'One', checked: false },
        { text: 'Two', checked: true }
      ]
    })
  })
})
