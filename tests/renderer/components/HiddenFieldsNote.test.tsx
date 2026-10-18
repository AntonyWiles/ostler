// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HiddenFieldsNote } from '@renderer/components/HiddenFieldsNote'
import { HiddenAtLevelNote } from '@renderer/components/InterfaceLevelSwitch'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import type { InterfaceLevel } from '@shared/interface-level'

/**
 * The quiet note under a form that leaves something out: the task type's note
 * and the level's notes read alike, a sentence of what is hidden and where,
 * then the button that shows it.
 */

function atLevel(level: InterfaceLevel, what: 'fields' | 'settings', onChange = vi.fn()) {
  render(
    <StaticInterfaceLevelProvider level={level} onChange={onChange}>
      <HiddenAtLevelNote what={what} />
    </StaticInterfaceLevelProvider>
  )
  return onChange
}

describe('the hidden fields note', () => {
  it('says what is hidden, then offers to show it', () => {
    const onAction = vi.fn()
    render(<HiddenFieldsNote message="Something is hidden." action="Show it" onAction={onAction} />)
    const note = screen.getByText('Something is hidden.').closest('p')
    expect(note).toHaveClass('hidden-fields-note')
    fireEvent.click(screen.getByRole('button', { name: 'Show it' }))
    expect(onAction).toHaveBeenCalledOnce()
  })

  it('is the button alone, a quiet link, with no sentence', () => {
    render(<HiddenFieldsNote action="Show all fields" onAction={() => {}} />)
    const note = screen.getByRole('button', { name: 'Show all fields' }).closest('p')
    expect(note).toHaveClass('hidden-fields-note')
    expect(note).toHaveTextContent(/^Show all fields$/)
  })

  it('says empty fields are hidden at the level, with the next level one click away', () => {
    const onChange = atLevel('essentials', 'fields')
    const sentence = screen.getByText('Empty fields are hidden at Essentials.')
    expect(sentence.closest('p')).toHaveClass('hidden-fields-note')
    fireEvent.click(screen.getByRole('button', { name: 'Show Standard' }))
    expect(onChange).toHaveBeenCalledWith('standard')
  })

  it('says which settings are hidden at the level', () => {
    const onChange = atLevel('standard', 'settings')
    const sentence = screen.getByText(
      'Settings this project doesn’t use yet are hidden at Standard.'
    )
    expect(sentence.closest('p')).toHaveClass('hidden-fields-note')
    fireEvent.click(screen.getByRole('button', { name: 'Show Everything' }))
    expect(onChange).toHaveBeenCalledWith('everything')
  })

  it('says nothing at Everything', () => {
    atLevel('everything', 'fields')
    expect(screen.queryByText(/hidden/)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
