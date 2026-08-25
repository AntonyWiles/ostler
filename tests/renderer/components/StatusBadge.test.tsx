// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StatusBadge } from '@renderer/components/StatusBadge'

describe('StatusBadge', () => {
  it('renders with capitalized status as default label', () => {
    const { container } = render(<StatusBadge status="healthy" />)
    const badge = screen.getByText('Healthy')
    expect(badge).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('badge', 'badge-healthy')
  })

  it('renders custom label when provided', () => {
    const { container } = render(<StatusBadge status="error" label="Failed (3 retries)" />)
    expect(screen.getByText('Failed (3 retries)')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('badge', 'badge-error')
  })

  it('handles warning and unknown statuses correctly', () => {
    const { rerender, container } = render(<StatusBadge status="warning" />)
    expect(screen.getByText('Warning')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('badge', 'badge-warning')

    rerender(<StatusBadge status="unknown" />)
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('badge', 'badge-unknown')
  })
})
