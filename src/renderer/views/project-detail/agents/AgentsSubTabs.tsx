import React from 'react'
import { useSearchParams } from 'react-router-dom'

export type AgentsSubTab = 'tasks' | 'workspace' | 'queue' | 'blockers' | 'settings'

const SUB_TABS: Array<{ id: AgentsSubTab; label: string }> = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'queue', label: 'Queue' },
  { id: 'blockers', label: 'Blockers' },
  { id: 'settings', label: 'Settings' }
]

export function useAgentsSubTab(projectId?: string): [AgentsSubTab, (tab: AgentsSubTab) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get('section')
  let activeSubTab: AgentsSubTab = SUB_TABS.some((s) => s.id === raw) ? (raw as AgentsSubTab) : 'tasks'

  if (raw === null && projectId) {
    // No section in the URL yet -- reopen whichever sub-tab was last used
    // for this project instead of always resetting to Tasks.
    try {
      const remembered = localStorage.getItem(`nexus.lastAgentsSection.${projectId}`)
      if (SUB_TABS.some((s) => s.id === remembered)) activeSubTab = remembered as AgentsSubTab
    } catch {
      // localStorage unavailable -- keep the Tasks default
    }
  }

  const selectSubTab = (tab: AgentsSubTab) => {
    try {
      if (projectId) localStorage.setItem(`nexus.lastAgentsSection.${projectId}`, tab)
    } catch {
      // ignore -- remembering the sub-tab is a convenience, not required
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('section', tab)
        return next
      },
      { replace: true }
    )
  }

  return [activeSubTab, selectSubTab]
}

interface AgentsSubTabNavProps {
  activeSubTab: AgentsSubTab
  selectSubTab: (tab: AgentsSubTab) => void
}

export function AgentsSubTabNav({ activeSubTab, selectSubTab }: AgentsSubTabNavProps) {
  return (
    <nav className="nexus-agents-subtabs" aria-label="Agents sub-views" aria-orientation="vertical">
      {SUB_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeSubTab === tab.id}
          className={`nexus-agents-subtab${activeSubTab === tab.id ? ' active' : ''}`}
          onClick={() => selectSubTab(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  )
}
