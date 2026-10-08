// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { HarnessSettingsSection } from '@renderer/views/settings/HarnessSettingsSection'
import type { HarnessProjectState, RendererProject } from '@shared/nexus-api'
import { installNexusApi } from '../../fixtures/nexus-api'

describe('HarnessSettingsSection Auto-Dispatch', () => {
  const mockProject: RendererProject = {
    id: 'proj-harness-test',
    name: 'Nexus Test',
    path: '/path/to/project',
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: Date.now(),
    lastActivity: null,
    hasAutomationToken: false,
    harnessCommitRules: []
  }

  const mockHarnessState: HarnessProjectState = {
    projectId: 'proj-harness-test',
    hasHarness: true,
    activeSessions: [],
    reviewSessions: [],
    workspaceCapacity: { used: 0, maximum: 4 },
    taskQueue: [],
    filePresence: [],
    questions: [],
    watcherRunning: true,
    snapshots: [],
    recoveryRecords: []
  }

  const getAutoDispatchMock = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      projectId: 'proj-harness-test',
      enabled: false,
      maxConcurrentEmbeddedSessions: 1,
      aiOverrideEnabled: false,
      defaultProvider: 'openai',
      defaultModel: 'gpt-4o',
      autoQueueReadyWork: false,
      autoAcceptNoChangeSessions: false,
      autoArchiveDoneAfterDays: 0
    }
  })

  const updateAutoDispatchMock = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      projectId: 'proj-harness-test',
      enabled: true,
      maxConcurrentEmbeddedSessions: 2,
      aiOverrideEnabled: true,
      defaultProvider: 'anthropic',
      defaultModel: 'claude-3-5-sonnet-20240620',
      autoQueueReadyWork: false,
      autoAcceptNoChangeSessions: false,
      autoArchiveDoneAfterDays: 0
    }
  })

  const getConfigMock = vi.fn().mockResolvedValue({
    ok: true,
    value: { automationApi: { enabled: true, port: 8935 } }
  })

  beforeEach(() => {
    vi.clearAllMocks()
    installNexusApi({
      getProjectAutoDispatchConfig: getAutoDispatchMock,
      updateProjectAutoDispatchConfig: updateAutoDispatchMock,
      getConfig: getConfigMock
    })
  })

  it('loads and displays auto-dispatch settings', async () => {
    render(
      <HarnessSettingsSection
        id="proj-harness-test"
        project={mockProject}
        setProject={vi.fn()}
        refreshProjects={vi.fn()}
        harnessState={mockHarnessState}
        harnessReport={null}
        harnessPort={4000}
        harnessBusy={false}
        setHarnessBusy={vi.fn()}
        setHarnessError={vi.fn()}
        runHarnessAction={vi.fn()}
      />
    )

    expect(screen.getByText('Auto-dispatch settings')).toBeInTheDocument()
    expect(screen.getByText('Use Settings → AI')).toBeInTheDocument()
    expect(screen.getByLabelText('Project auto-dispatch provider override')).toBeDisabled()
    expect(screen.getByLabelText('Project auto-dispatch model override')).toBeDisabled()
    await waitFor(() => {
      expect(getAutoDispatchMock).toHaveBeenCalledWith('proj-harness-test')
    })
  })

  it('updates auto-dispatch settings on save', async () => {
    render(
      <HarnessSettingsSection
        id="proj-harness-test"
        project={mockProject}
        setProject={vi.fn()}
        refreshProjects={vi.fn()}
        harnessState={mockHarnessState}
        harnessReport={null}
        harnessPort={4000}
        harnessBusy={false}
        setHarnessBusy={vi.fn()}
        setHarnessError={vi.fn()}
        runHarnessAction={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(getAutoDispatchMock).toHaveBeenCalled()
    })

    const toggle = screen.getByLabelText('Enable auto-dispatch')
    fireEvent.click(toggle)

    const concurrencyInput = screen.getByLabelText('Max concurrent embedded sessions')
    fireEvent.change(concurrencyInput, { target: { value: '2' } })

    fireEvent.click(screen.getByLabelText('Override AI provider and model for this project'))

    const providerSelect = screen.getByLabelText('Project auto-dispatch provider override')
    fireEvent.change(providerSelect, { target: { value: 'anthropic' } })

    const saveButton = screen.getByRole('button', { name: /save auto-dispatch settings/i })
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(updateAutoDispatchMock).toHaveBeenCalledWith('proj-harness-test', {
        enabled: true,
        maxConcurrentEmbeddedSessions: 2,
        aiOverrideEnabled: true,
        defaultProvider: 'anthropic',
        defaultModel: 'claude-3-5-sonnet-20240620',
        autoQueueReadyWork: false,
        autoAcceptNoChangeSessions: false,
        autoArchiveDoneAfterDays: 0
      })
      expect(screen.getByText('Settings saved')).toBeInTheDocument()
    })
  })

  it('hides the automation token until Reveal and has main copy the connection text', async () => {
    const copyConnectionMock = vi.fn().mockResolvedValue({ ok: true, value: 'masked' })
    const revealMock = vi.fn().mockResolvedValue({ ok: true, value: 'automation-secret' })
    installNexusApi({
      getProjectAutoDispatchConfig: getAutoDispatchMock,
      updateProjectAutoDispatchConfig: updateAutoDispatchMock,
      getConfig: getConfigMock,
      copyProjectConnection: copyConnectionMock,
      revealProjectToken: revealMock
    })

    render(
      <HarnessSettingsSection
        id="proj-harness-test"
        project={{ ...mockProject, hasAutomationToken: true }}
        setProject={vi.fn()}
        refreshProjects={vi.fn()}
        harnessState={mockHarnessState}
        harnessReport={null}
        harnessPort={4000}
        harnessBusy={false}
        setHarnessBusy={vi.fn()}
        setHarnessError={vi.fn()}
        runHarnessAction={vi.fn()}
      />
    )

    await waitFor(() => expect(getConfigMock).toHaveBeenCalled())

    fireEvent.click(screen.getByText('Planning automation API'))
    expect(screen.queryByText('automation-secret')).not.toBeInTheDocument()
    // The "Connect manually (advanced)" harness section has its own Copy
    // button; the automation section's is the first one in document order.
    const [copyButton] = screen.getAllByRole('button', { name: 'Copy' })
    await waitFor(() => expect(copyButton).not.toBeDisabled())
    fireEvent.click(copyButton)
    await waitFor(() =>
      expect(copyConnectionMock).toHaveBeenCalledWith('proj-harness-test', 'automation')
    )

    fireEvent.click(screen.getByRole('button', { name: 'Reveal automation token' }))
    expect(await screen.findByText('automation-secret')).toBeInTheDocument()
    expect(revealMock).toHaveBeenCalledWith('proj-harness-test', 'automation')
  })
})
