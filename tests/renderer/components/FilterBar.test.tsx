// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FilterBar } from '@renderer/components/FilterBar'
import type { WatchedProject } from '@shared/nexus-api'

const mockProjects: WatchedProject[] = [
  {
    id: 'proj-1',
    name: 'Alpha Project',
    path: '/path/to/alpha',
    color: '#3b82f6',
    enabled: true,
    harnessToken: 'token-alpha',
    harnessCommitRules: [],
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: Date.now(),
    lastActivity: null
  },
  {
    id: 'proj-2',
    name: 'Beta Project',
    path: '/path/to/beta',
    color: '#10b981',
    enabled: true,
    harnessToken: 'token-beta',
    harnessCommitRules: [],
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: Date.now(),
    lastActivity: null
  }
]

describe('FilterBar', () => {
  it('renders all filter controls and project options', () => {
    render(
      <FilterBar
        projects={mockProjects}
        selectedProjectId={null}
        selectedCategory={null}
        selectedType={null}
        searchQuery=""
        onProjectChange={vi.fn()}
        onCategoryChange={vi.fn()}
        onTypeChange={vi.fn()}
        onSearchChange={vi.fn()}
        onClear={vi.fn()}
      />
    )

    expect(screen.getByText('All Projects')).toBeInTheDocument()
    expect(screen.getByText('Alpha Project')).toBeInTheDocument()
    expect(screen.getByText('Beta Project')).toBeInTheDocument()
    expect(screen.getByText('All Categories')).toBeInTheDocument()
    expect(screen.getByText('All Types')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search files...')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear Filters' })).toBeInTheDocument()
  })

  it('triggers onProjectChange when project select changes', () => {
    const onProjectChange = vi.fn()
    render(
      <FilterBar
        projects={mockProjects}
        selectedProjectId={null}
        selectedCategory={null}
        selectedType={null}
        searchQuery=""
        onProjectChange={onProjectChange}
        onCategoryChange={vi.fn()}
        onTypeChange={vi.fn()}
        onSearchChange={vi.fn()}
        onClear={vi.fn()}
      />
    )

    const projectSelect = screen.getAllByRole('combobox')[0]
    fireEvent.change(projectSelect, { target: { value: 'proj-2' } })
    expect(onProjectChange).toHaveBeenCalledWith('proj-2')

    fireEvent.change(projectSelect, { target: { value: '' } })
    expect(onProjectChange).toHaveBeenCalledWith(null)
  })

  it('triggers onCategoryChange and onTypeChange when category/type select changes', () => {
    const onCategoryChange = vi.fn()
    const onTypeChange = vi.fn()
    render(
      <FilterBar
        projects={mockProjects}
        selectedProjectId="proj-1"
        selectedCategory="source"
        selectedType="add"
        searchQuery=""
        onProjectChange={vi.fn()}
        onCategoryChange={onCategoryChange}
        onTypeChange={onTypeChange}
        onSearchChange={vi.fn()}
        onClear={vi.fn()}
      />
    )

    const selects = screen.getAllByRole('combobox')
    const categorySelect = selects[1]
    const typeSelect = selects[2]

    fireEvent.change(categorySelect, { target: { value: 'test' } })
    expect(onCategoryChange).toHaveBeenCalledWith('test')

    fireEvent.change(typeSelect, { target: { value: 'unlink' } })
    expect(onTypeChange).toHaveBeenCalledWith('unlink')
  })

  it('triggers onSearchChange when search input value changes', () => {
    const onSearchChange = vi.fn()
    render(
      <FilterBar
        projects={mockProjects}
        selectedProjectId={null}
        selectedCategory={null}
        selectedType={null}
        searchQuery="init"
        onProjectChange={vi.fn()}
        onCategoryChange={vi.fn()}
        onTypeChange={vi.fn()}
        onSearchChange={onSearchChange}
        onClear={vi.fn()}
      />
    )

    const input = screen.getByPlaceholderText('Search files...')
    expect(input).toHaveValue('init')

    fireEvent.change(input, { target: { value: 'new query' } })
    expect(onSearchChange).toHaveBeenCalledWith('new query')
  })

  it('triggers onClear when Clear Filters button is clicked', () => {
    const onClear = vi.fn()
    render(
      <FilterBar
        projects={mockProjects}
        selectedProjectId="proj-1"
        selectedCategory="style"
        selectedType="change"
        searchQuery="header"
        onProjectChange={vi.fn()}
        onCategoryChange={vi.fn()}
        onTypeChange={vi.fn()}
        onSearchChange={vi.fn()}
        onClear={onClear}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })
})
