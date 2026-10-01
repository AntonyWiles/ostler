import React from 'react'
import { ProjectDetailTab } from './types'

const TABS: Array<{ id: ProjectDetailTab; label: string }> = [
  { id: 'code', label: 'Code' },
  { id: 'library', label: 'Library' },
  { id: 'overview', label: 'Overview' }
]

interface ProjectDetailTabsNavProps {
  activeTab: ProjectDetailTab
  selectTab: (tab: ProjectDetailTab) => void
}

/**
 * Tabs with self-explanatory labels. The heading and blurb this used to
 * render below the nav only restated the selected tab's name.
 */
export function ProjectDetailTabsNav({ activeTab, selectTab }: ProjectDetailTabsNavProps) {
  return (
    <nav className="nexus-project-detail-tabs" aria-label="Project detail views">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          className={`nexus-project-detail-tab${activeTab === tab.id ? ' active' : ''}`}
          onClick={() => selectTab(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  )
}
