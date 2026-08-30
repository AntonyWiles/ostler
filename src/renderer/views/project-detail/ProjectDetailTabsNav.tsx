import React from 'react'
import { ProjectDetailTab } from './types'

const TABS: Array<{ id: ProjectDetailTab; label: string; heading: string; blurb: string }> = [
  {
    id: 'agents',
    label: 'Agents',
    heading: 'Agents & Planning',
    blurb: 'Project tasks, execution queue, sandboxed agent sessions, and harness status.'
  },
  {
    id: 'code',
    label: 'Code',
    heading: 'Code Workspace',
    blurb:
      'Browse and edit files across isolated agent session branches and your read-only checkout.'
  },
  {
    id: 'overview',
    label: 'Overview',
    heading: 'Project Overview',
    blurb: 'Live project summary, current Git working tree status, and project notes.'
  }
]

interface ProjectDetailTabsNavProps {
  activeTab: ProjectDetailTab
  selectTab: (tab: ProjectDetailTab) => void
}

export function ProjectDetailTabsNav({ activeTab, selectTab }: ProjectDetailTabsNavProps) {
  const active = TABS.find((tab) => tab.id === activeTab) ?? TABS[0]

  return (
    <>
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

      <div className="nexus-project-detail-tab-header">
        <div>
          <h2>{active.heading}</h2>
          <p>{active.blurb}</p>
        </div>
      </div>
    </>
  )
}
