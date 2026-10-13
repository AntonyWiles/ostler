// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type {
  HarnessSession,
  HarnessSessionDiff,
  HarnessTask,
  PlanningWorkItem,
  RecentAgentRun
} from '@shared/nexus-api'
import { NeedsYouSection } from '@renderer/views/workspace/agents/NeedsYouSection'
import { RunningNowSection } from '@renderer/views/workspace/agents/RunningNowSection'
import { RecentRunsSection } from '@renderer/views/workspace/agents/RecentRunsSection'
import { ConfirmProvider } from '@renderer/ui'
import { installNexusApi } from '../../fixtures/nexus-api'

const HOUR = 60 * 60 * 1000

function session(
  id: string,
  title: string,
  overrides: Partial<HarnessSession> = {}
): HarnessSession {
  return {
    id,
    title,
    startedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
    lastUpdate: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    statusNote: '',
    status: 'active',
    blocked: false,
    workspace: {
      branchName: `nexus/session/${id}`,
      worktreePath: `C:/data/slots/${id}`,
      baseBranch: 'main',
      baseCommit: 'abc',
      slotId: 'slot-1'
    },
    token: '',
    lastSeenAt: null,
    taskId: `task-${id}`,
    provenance: 'embedded',
    ...overrides
  } as HarnessSession
}

const DIFF: HarnessSessionDiff = {
  branchName: 'nexus/session/r1',
  baseBranch: 'main',
  filesChanged: 3,
  insertions: 40,
  deletions: 12,
  files: [],
  patch: '',
  patchTruncated: false,
  committedFilesChanged: 3,
  committedInsertions: 40,
  committedDeletions: 12,
  hasUncommittedChanges: false,
  uncommittedFiles: [],
  mergeReadiness: 'ready',
  mergeReadinessReason: ''
}

describe('The Agents view as a control room', () => {
  it('Needs you shows questions first, then each run in review with its diff and verdicts', async () => {
    const runHarnessAction = vi.fn(async (action: () => Promise<{ ok: boolean }>) => {
      await action()
      return true
    })
    const mergeHarnessSessionWorkspace = vi.fn(async () => ({ ok: true as const, value: null }))
    const rejectHarnessSessionWorkspace = vi.fn(async () => ({ ok: true as const, value: null }))
    installNexusApi({
      getHarnessSessionDiff: async () => ({ ok: true, value: DIFF }),
      mergeHarnessSessionWorkspace: mergeHarnessSessionWorkspace as never,
      rejectHarnessSessionWorkspace: rejectHarnessSessionWorkspace as never
    })
    render(
      <ConfirmProvider>
        <NeedsYouSection
          projectId="p1"
          questions={<p>Which colour should the button be?</p>}
          reviewSessions={[session('r1', 'Fix the header', { status: 'done' })]}
          busy={false}
          runHarnessAction={runHarnessAction}
          openSessionReview={vi.fn()}
        />
      </ConfirmProvider>
    )
    const section = screen.getByRole('region', { name: 'Needs you' })
    expect(within(section).getByText('Which colour should the button be?')).toBeInTheDocument()
    const row = within(section).getByRole('list', { name: 'Runs waiting for review' })
    expect(await within(row).findByText(/3 files changed/)).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Discard changes' })).toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: 'Accept changes' }))
    await waitFor(() => expect(mergeHarnessSessionWorkspace).toHaveBeenCalledWith('p1', 'r1'))

    fireEvent.click(within(row).getByRole('button', { name: 'Reject…' }))
    fireEvent.change(screen.getByRole('textbox', { name: /Why is this being rejected/ }), {
      target: { value: 'Wrong file' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reject and discard changes' }))
    await waitFor(() =>
      // No next-run model: the agent settings were not read (getConfig is not mocked).
      expect(rejectHarnessSessionWorkspace).toHaveBeenCalledWith(
        'p1',
        'r1',
        'Wrong file',
        'retry',
        undefined
      )
    )
  })

  it('Needs you says so when nothing is waiting', () => {
    installNexusApi()
    render(
      <ConfirmProvider>
        <NeedsYouSection
          projectId="p1"
          questions={null}
          reviewSessions={[]}
          busy={false}
          runHarnessAction={vi.fn()}
          openSessionReview={vi.fn()}
        />
      </ConfirmProvider>
    )
    expect(screen.getByText(/Nothing needs you right now/)).toBeInTheDocument()
  })

  it('Running now shows the task, run time, last activity, Watch and the emergency actions', async () => {
    installNexusApi()
    const openTranscript = vi.fn()
    const task = { id: 'task-s1', title: 'Add the pricing page', claimedBy: 's1' } as HarnessTask
    render(
      <ConfirmProvider>
        <RunningNowSection
          projectId="p1"
          sessions={[session('s1', 'Built-in agent run', { statusNote: 'Editing src/app.ts' })]}
          tasks={[task]}
          busy={false}
          runHarnessAction={vi.fn()}
          openTranscript={openTranscript}
          openSessionReview={vi.fn()}
        />
      </ConfirmProvider>
    )
    const section = screen.getByRole('region', { name: 'Running now' })
    expect(within(section).getByText('Add the pricing page')).toBeInTheDocument()
    expect(within(section).getByText(/Running for 2 hours/)).toBeInTheDocument()
    expect(
      within(section).getByText(/Last activity 5 minutes ago: Editing src\/app.ts/)
    ).toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Watch Add the pricing page' }))
    expect(openTranscript).toHaveBeenCalledWith('s1')

    fireEvent.click(within(section).getByRole('button', { name: 'Emergency…' }))
    expect(await screen.findByRole('menuitem', { name: /Stop agent/ })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Force end/ })).toBeInTheDocument()
  })

  it('Recent runs lists outcome, duration and links', async () => {
    const run: RecentAgentRun = {
      sessionId: 'old',
      title: 'Built-in agent run',
      taskId: 'task-old',
      provenance: 'embedded',
      startedAt: Date.now() - 2 * HOUR,
      endedAt: Date.now() - HOUR,
      outcome: 'accepted',
      detail: 'Merged into main'
    }
    installNexusApi({ listRecentAgentRuns: async () => ({ ok: true, value: [run] }) })
    const openWorkItem = vi.fn()
    const item = {
      id: 'w1',
      title: 'Write the docs',
      linkedHarnessTaskId: 'task-old'
    } as PlanningWorkItem
    render(
      <RecentRunsSection
        projectId="p1"
        refreshKey={1}
        workItems={[item]}
        openWorkItem={openWorkItem}
      />
    )
    const section = screen.getByRole('region', { name: 'Recent runs' })
    expect(await within(section).findByText('Accepted')).toBeInTheDocument()
    expect(within(section).getByText(/Ran for 1 hour/)).toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Open task' }))
    expect(openWorkItem).toHaveBeenCalledWith(item)
    expect(
      within(section).getByRole('button', { name: 'Transcript of Write the docs' })
    ).toBeInTheDocument()
  })
})
