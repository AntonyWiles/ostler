import React from 'react'
import type { WatchedProject, FileCategory, FileChangeType } from '@shared/nexus-api'
import './FilterBar.css'

export interface FilterBarProps {
  projects: WatchedProject[]
  selectedProjectId: string | null
  selectedCategory: FileCategory | null
  selectedType: FileChangeType | null
  searchQuery: string
  onProjectChange: (id: string | null) => void
  onCategoryChange: (cat: FileCategory | null) => void
  onTypeChange: (type: FileChangeType | null) => void
  onSearchChange: (query: string) => void
  onClear: () => void
}

export const FilterBar: React.FC<FilterBarProps> = ({
  projects,
  selectedProjectId,
  selectedCategory,
  selectedType,
  searchQuery,
  onProjectChange,
  onCategoryChange,
  onTypeChange,
  onSearchChange,
  onClear
}) => {
  return (
    <div className="nexus-filter-bar">
      <select
        value={selectedProjectId || ''}
        onChange={(e) => onProjectChange(e.target.value || null)}
      >
        <option value="">All Projects</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>

      <select
        value={selectedCategory || ''}
        onChange={(e) => onCategoryChange((e.target.value as FileCategory) || null)}
      >
        <option value="">All Categories</option>
        {[
          'source',
          'style',
          'markup',
          'config',
          'documentation',
          'build',
          'test',
          'media',
          'dependency',
          'other'
        ].map((cat) => (
          <option key={cat} value={cat}>
            {cat}
          </option>
        ))}
      </select>

      <select
        value={selectedType || ''}
        onChange={(e) => onTypeChange((e.target.value as FileChangeType) || null)}
      >
        <option value="">All Types</option>
        {['add', 'change', 'unlink', 'addDir', 'unlinkDir'].map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>

      <input
        type="text"
        placeholder="Search files..."
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
      />

      <button className="nexus-filter-clear" onClick={onClear}>
        Clear Filters
      </button>
    </div>
  )
}
