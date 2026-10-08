// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ExecutionQueueSection } from '@renderer/views/planning/ExecutionQueueSection'
import type { HarnessProjectState, HarnessSession, HarnessTask } from '@shared/nexus-api'
import { installNexusApi } from '../../fixtures/nexus-api'

function task(id: string, title: string, status: HarnessTask['status']): HarnessTask {
  return {
    id,
    title,
    details: '',
    status,
    priority: 'medium',
    reservedBy: null,
    claimedBy: null,
    createdAt: Date.now(),
    planningWorkItemId: null
  } as unknown as HarnessTask
}

function session(id: string, title: string): HarnessSession {
  return {
    id,
    title,
    status: 'active',
    blocked: false,
    provenance: 'embedded',
    startedAt: new Date().toISOString(),
    lastUpdate: new Date().toISOString(),
    statusNote: '',
    workspace: null,
    token: 'tok',
    lastSeenAt: null
  } as unknown as HarnessSession
}

function harnessState(tasks: HarnessTask[], sessions: HarnessSession[] = []): HarnessProjectState {
  return {
    projectId: 'p1',
    hasHarness: true,
    activeSessions: sessions,
    reviewSessions: [],
    workspaceCapacity: { used: 0, maximum: 4 },
    taskQueue: tasks,
    filePresence: [],
    questions: [],
    watcherRunning: true,
    snapshots: [],
    recoveryRecords: []
  } as unknown as HarnessProjectState
}

function renderQueue(
  tasks: HarnessTask[],
  extra: {
    sessions?: HarnessSession[]
    openSessionTranscript?: (sessionId: string) => void
  } = {}
) {
  installNexusApi({
    getProjectAutoDispatchConfig: async () => ({ ok: false, error: 'not configured' })
  })
  return render(
    <ExecutionQueueSection
      id="p1"
      openSessionTranscript={extra.openSessionTranscript}
      harnessState={harnessState(tasks, extra.sessions)}
      reviewSessions={[]}
      runnableHarnessTasks={tasks.filter((t) => t.status === 'pending')}
      workspaceSlotsFull={false}
      planningWorkItems={[]}
      planningMilestones={[]}
      harnessBusy={false}
      openPlanningTask={vi.fn()}
      copyPlanningTaskHandoff={vi.fn()}
      startSandboxedSession={vi.fn()}
      startEmbeddedSession={vi.fn()}
      nudgeHarnessTask={vi.fn()}
      toggleHarnessTaskAutoContinue={vi.fn()}
      changeHarnessTaskPriority={vi.fn()}
      cancelHarnessTask={vi.fn()}
      resumeSessionPrompt={vi.fn()}
      runHarnessAction={vi.fn()}
      persistHarnessQueueOrder={vi.fn()}
    />
  )
}

const MIXED = [
  task('t1', 'Still queued work', 'pending'),
  task('t2', 'Finished work', 'complete'),
  task('t3', 'Also finished', 'complete')
]

describe('ExecutionQueueSection completed tasks', () => {
  it('hides completed tasks by default', () => {
    renderQueue(MIXED)
    expect(screen.getByText('Still queued work')).toBeTruthy()
    expect(screen.queryByText('Finished work')).toBeNull()
    expect(screen.queryByText('Also finished')).toBeNull()
  })

  it('shows them once "Include completed" is ticked', () => {
    renderQueue(MIXED)
    fireEvent.click(screen.getByRole('checkbox', { name: /Include completed/ }))
    expect(screen.getByText('Finished work')).toBeTruthy()
    expect(screen.getByText('Also finished')).toBeTruthy()
  })

  it('counts the hidden completed tasks on the toggle', () => {
    renderQueue(MIXED)
    expect(screen.getByText('Include completed (2)')).toBeTruthy()
  })

  it('still shows completed tasks when the Complete stage is selected outright', () => {
    renderQueue(MIXED)
    fireEvent.click(screen.getByRole('button', { name: /Complete/ }))
    expect(screen.getByText('Finished work')).toBeTruthy()
    expect(screen.queryByText('Still queued work')).toBeNull()
  })

  it('counts the Open chip by what selecting it would show', () => {
    renderQueue(MIXED)
    const openChip = screen.getByRole('button', { name: /Open/ })
    // One runnable task, not all three.
    expect(openChip.textContent).toContain('1')
  })

  it('explains an all-complete queue instead of blaming the filters', () => {
    renderQueue([task('t2', 'Finished work', 'complete')])
    expect(screen.getByText(/Nothing left to run/)).toBeTruthy()
    expect(screen.getByText(/1 completed agent run is hidden/)).toBeTruthy()
  })

  it('leaves cancelled tasks visible', () => {
    renderQueue([task('t4', 'Abandoned work', 'cancelled')])
    expect(screen.getByText('Abandoned work')).toBeTruthy()
  })
})

describe('ExecutionQueueSection transcript access', () => {
  const running = (() => {
    const claimed = task('t9', 'Work underway', 'claimed')
    return { ...claimed, claimedBy: 'sess-1' } as HarnessTask
  })()

  it('offers the live transcript while the agent is still working', () => {
    const openSessionTranscript = vi.fn()
    renderQueue([running], {
      sessions: [session('sess-1', 'Agent one')],
      openSessionTranscript
    })

    fireEvent.click(screen.getByRole('button', { name: /Watch live/ }))

    expect(openSessionTranscript).toHaveBeenCalledWith('sess-1')
  })

  it('says nothing about a transcript for a task no session owns', () => {
    renderQueue([task('t1', 'Still queued work', 'pending')], {
      openSessionTranscript: vi.fn()
    })

    expect(screen.queryByRole('button', { name: /Watch live/ })).toBeNull()
  })
})
