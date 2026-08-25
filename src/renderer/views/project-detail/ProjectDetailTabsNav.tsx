import React from 'react'
import {
  AgentConversationState,
  ImprovementReview,
  ProjectKnowledgeState,
  WatchEvent
} from '@shared/nexus-api'
import { CodeWorkspaceRoot, ProjectDetailTab } from './types'

interface ProjectDetailTabsNavProps {
  activeTab: ProjectDetailTab
  selectTab: (tab: ProjectDetailTab) => void
  totalActionableAgents: number
  codeWorkspaceRoots: CodeWorkspaceRoot[]
  knowledge: ProjectKnowledgeState | null
  agentConversations: AgentConversationState | null
  improvementReview: ImprovementReview | null
  activities: WatchEvent[]
}

export function ProjectDetailTabsNav({
  activeTab,
  selectTab,
  totalActionableAgents,
  codeWorkspaceRoots,
  knowledge,
  agentConversations,
  improvementReview,
  activities
}: ProjectDetailTabsNavProps) {
  return (
    <>
      <nav className="nexus-project-detail-tabs" aria-label="Project detail views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className={`nexus-project-detail-tab${activeTab === 'overview' ? ' active' : ''}`}
          onClick={() => selectTab('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'agents'}
          className={`nexus-project-detail-tab${activeTab === 'agents' ? ' active' : ''}`}
          onClick={() => selectTab('agents')}
        >
          Agents
          {totalActionableAgents > 0 && (
            <span className="nexus-project-detail-tab-badge">{totalActionableAgents}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'code'}
          className={`nexus-project-detail-tab${activeTab === 'code' ? ' active' : ''}`}
          onClick={() => selectTab('code')}
        >
          Code
          {codeWorkspaceRoots.length > 0 && (
            <span className="nexus-project-detail-tab-badge">{codeWorkspaceRoots.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'knowledge'}
          className={`nexus-project-detail-tab${activeTab === 'knowledge' ? ' active' : ''}`}
          onClick={() => selectTab('knowledge')}
        >
          Knowledge
          {knowledge && knowledge.documents.length > 0 && (
            <span className="nexus-project-detail-tab-badge">{knowledge.documents.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'conversations'}
          className={`nexus-project-detail-tab${activeTab === 'conversations' ? ' active' : ''}`}
          onClick={() => selectTab('conversations')}
        >
          Conversations
          {agentConversations && agentConversations.conversations.length > 0 && (
            <span className="nexus-project-detail-tab-badge">
              {agentConversations.conversations.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'insights'}
          className={`nexus-project-detail-tab${activeTab === 'insights' ? ' active' : ''}`}
          onClick={() => selectTab('insights')}
        >
          AI Review
          {improvementReview && improvementReview.suggestions.length > 0 && (
            <span className="nexus-project-detail-tab-badge">
              {improvementReview.suggestions.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'activity'}
          className={`nexus-project-detail-tab${activeTab === 'activity' ? ' active' : ''}`}
          onClick={() => selectTab('activity')}
        >
          Activity
          {activities.length > 0 && (
            <span className="nexus-project-detail-tab-badge">{activities.length}</span>
          )}
        </button>
      </nav>

      <div className="nexus-project-detail-tab-header">
        <div>
          <h2>
            {activeTab === 'overview' && 'Project Overview'}
            {activeTab === 'agents' && 'Agents & Planning'}
            {activeTab === 'code' && 'Code Workspace'}
            {activeTab === 'knowledge' && 'Document Knowledge'}
            {activeTab === 'conversations' && 'Imported Conversations'}
            {activeTab === 'insights' && 'Automated AI Review'}
            {activeTab === 'activity' && 'Activity Log'}
          </h2>
          <p>
            {activeTab === 'overview' &&
              'Live project summary, current Git working tree status, and project notes.'}
            {activeTab === 'agents' &&
              'Project tasks, execution queue, sandboxed agent sessions, and harness status.'}
            {activeTab === 'code' &&
              'Browse and edit files across isolated agent session branches and your read-only checkout.'}
            {activeTab === 'knowledge' &&
              'Index and review project documentation, design records, and engineering prompts.'}
            {activeTab === 'conversations' &&
              'Import Codex or Claude CLI sessions to generate and annotate AI summaries.'}
            {activeTab === 'insights' &&
              '15-minute background reviews of stored monitoring history and task recommendations.'}
            {activeTab === 'activity' &&
              'Real-time filesystem watch events categorized by file type.'}
          </p>
        </div>
      </div>
    </>
  )
}
