// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Avatar, initials } from '@renderer/ui'

describe('Avatar', () => {
  it('is an image named by the person, showing their initials', () => {
    render(<Avatar name="Ada Lovelace" />)
    const avatar = screen.getByRole('img', { name: 'Ada Lovelace' })
    expect(avatar).toHaveTextContent('AL')
    expect(avatar).toHaveAttribute('title', 'Ada Lovelace')
  })

  it('uses a given colour', () => {
    render(<Avatar name="nexus" color="rgb(1, 2, 3)" />)
    expect(screen.getByRole('img', { name: 'nexus' })).toHaveStyle({
      background: 'rgb(1, 2, 3)'
    })
  })

  it('takes up to two initials', () => {
    expect(initials('Ada Lovelace')).toBe('AL')
    expect(initials('Ada King Lovelace')).toBe('AL')
    expect(initials('nexus')).toBe('N')
    expect(initials('   ')).toBe('?')
  })
})
