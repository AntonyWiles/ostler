// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProjectDetailTabsNav } from '@renderer/views/project-detail/ProjectDetailTabsNav'
import type {
  AgentConversationState,
  ImprovementReview,
  ProjectKnowledgeState,
  WatchEvent
} from '@shared/nexus-api'
import type { CodeWorkspaceRoot } from '@renderer/views/project-detail/types'

describe('ProjectDetailTabsNav', () => {
  const defaultProps = {
    activeTab: 'overview' as const,
    selectTab: vi.fn(),
    totalActionableAgents: 0,
    codeWorkspaceRoots: [] as CodeWorkspaceRoot[],
    knowledge: null as ProjectKnowledgeState | null,
    agentConversations: null as AgentConversationState | null,
    improvementReview: null as ImprovementReview | null,
    activities: [] as WatchEvent[]
  }

  it('renders all tabs and highlights active tab with aria-selected', () => {
    render(<ProjectDetailTabsNav {...defaultProps} activeTab="overview" />)

    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    const agentsTab = screen.getByRole('tab', { name: 'Agents' })
    const codeTab = screen.getByRole('tab', { name: 'Code' })
    const knowledgeTab = screen.getByRole('tab', { name: 'Knowledge' })
    const conversationsTab = screen.getByRole('tab', { name: 'Conversations' })
    const aiReviewTab = screen.getByRole('tab', { name: 'AI Review' })
    const activityTab = screen.getByRole('tab', { name: 'Activity' })

    expect(overviewTab).toHaveAttribute('aria-selected', 'true')
    expect(overviewTab).toHaveClass('active')
    expect(agentsTab).toHaveAttribute('aria-selected', 'false')
    expect(codeTab).toHaveAttribute('aria-selected', 'false')
    expect(knowledgeTab).toHaveAttribute('aria-selected', 'false')
    expect(conversationsTab).toHaveAttribute('aria-selected', 'false')
    expect(aiReviewTab).toHaveAttribute('aria-selected', 'false')
    expect(activityTab).toHaveAttribute('aria-selected', 'false')

    expect(screen.getByRole('heading', { level: 2, name: 'Project Overview' })).toBeInTheDocument()
  })

  it('calls selectTab when a tab is clicked', () => {
    const selectTab = vi.fn()
    render(<ProjectDetailTabsNav {...defaultProps} selectTab={selectTab} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Agents' }))
    expect(selectTab).toHaveBeenCalledWith('agents')

    fireEvent.click(screen.getByRole('tab', { name: 'AI Review' }))
    expect(selectTab).toHaveBeenCalledWith('insights')
  })

  it('renders badges when items are present', () => {
    const mockKnowledge: ProjectKnowledgeState = {
      documents: [
        {
          id: 'doc-1',
          projectId: 'proj-1',
          relativePath: 'README.md',
          extension: '.md',
          title: 'README',
          content: '# Readme',
          sizeBytes: 100,
          modifiedAt: Date.now(),
          indexedAt: Date.now(),
          status: 'accepted',
          feedback: ''
        }
      ],
      folders: [],
      lastScanAt: Date.now(),
      summary: null
    }

    const mockConversations: AgentConversationState = {
      sources: [],
      conversations: [
        {
          id: 'conv-1',
          projectId: 'proj-1',
          sourcePath: '/path/1',
          sourceFile: 'conv1.json',
          provider: 'claude',
          title: 'Claude session',
          content: '',
          messageCount: 5,
          modifiedAt: Date.now(),
          importedAt: Date.now()
        },
        {
          id: 'conv-2',
          projectId: 'proj-1',
          sourcePath: '/path/2',
          sourceFile: 'conv2.json',
          provider: 'codex',
          title: 'Codex session',
          content: '',
          messageCount: 3,
          modifiedAt: Date.now(),
          importedAt: Date.now()
        }
      ],
      lastImportedAt: Date.now(),
      latestReport: null,
      reportHistory: []
    }

    const mockReview: ImprovementReview = {
      projectId: 'proj-1',
      generatedAt: new Date().toISOString(),
      evidenceWindowStart: new Date().toISOString(),
      summary: 'Review summary',
      suggestions: [
        {
          id: 'sug-1',
          taskName: 'Fix edge case',
          taskDescription: 'Desc',
          priority: 'high',
          rationale: 'Reason',
          evidence: [],
          annotation: '',
          draftPreparedAt: null
        }
      ],
      error: null
    }

    const mockRoots: CodeWorkspaceRoot[] = [{ label: 'Local checkout', path: '/local' }]

    const mockActivities: WatchEvent[] = [
      {
        id: 'act-1',
        projectId: 'proj-1',
        type: 'change',
        relativePath: 'file.ts',
        extension: '.ts',
        sizeBytes: 123,
        timestamp: Date.now(),
        category: 'source'
      }
    ]

    render(
      <ProjectDetailTabsNav
        {...defaultProps}
        totalActionableAgents={3}
        codeWorkspaceRoots={mockRoots}
        knowledge={mockKnowledge}
        agentConversations={mockConversations}
        improvementReview={mockReview}
        activities={mockActivities}
      />
    )

    expect(screen.getByRole('tab', { name: /Agents/ })).toHaveTextContent('3')
    expect(screen.getByRole('tab', { name: /Code/ })).toHaveTextContent('1')
    expect(screen.getByRole('tab', { name: /Knowledge/ })).toHaveTextContent('1')
    expect(screen.getByRole('tab', { name: /Conversations/ })).toHaveTextContent('2')
    expect(screen.getByRole('tab', { name: /AI Review/ })).toHaveTextContent('1')
    expect(screen.getByRole('tab', { name: /Activity/ })).toHaveTextContent('1')
  })
})
