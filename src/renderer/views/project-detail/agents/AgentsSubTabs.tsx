import React from 'react'
import { useSearchParams } from 'react-router-dom'

export type AgentsSubTab = 'tasks' | 'workspace' | 'settings'

const SUB_TABS: Array<{ id: AgentsSubTab; label: string }> = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'settings', label: 'Settings' }
]

function normalizeSubTab(value: string | null): AgentsSubTab | null {
  // Queue is now part of Tasks, and Blockers moved into Planning's Today view.
  // Keep old bookmarks and remembered navigation pointed somewhere sensible
  // instead of dropping them on an unrelated view.
  if (value === 'queue' || value === 'blockers') return 'tasks'
  return SUB_TABS.some((tab) => tab.id === value) ? (value as AgentsSubTab) : null
}

export function useAgentsSubTab(projectId?: string): [AgentsSubTab, (tab: AgentsSubTab) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get('section')
  let activeSubTab: AgentsSubTab = normalizeSubTab(raw) ?? 'tasks'

  if (raw === null && projectId) {
    // No section in the URL yet -- reopen whichever sub-tab was last used
    // for this project instead of always resetting to Tasks.
    try {
      const remembered = localStorage.getItem(`nexus.lastAgentsSection.${projectId}`)
      activeSubTab = normalizeSubTab(remembered) ?? activeSubTab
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
