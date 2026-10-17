// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StaticInterfaceLevelProvider } from '@renderer/navigation/interface-level'
import { LevelExtra } from '@renderer/welcome/Welcome'

/** How much to show, offered once in the welcome's optional extras. */
describe('the welcome offers how much to show', () => {
  it('starts on the level the install has, and changes it', () => {
    const onChange = vi.fn()
    render(
      <StaticInterfaceLevelProvider level="essentials" onChange={onChange}>
        <ul>
          <LevelExtra />
        </ul>
      </StaticInterfaceLevelProvider>
    )
    expect(screen.getByRole('heading', { name: 'How much do you want to see?' })).toBeTruthy()
    const group = screen.getByRole('radiogroup', { name: 'How much to show' })
    expect(within(group).getByRole('radio', { name: 'Essentials' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByText(/The everyday controls/)).toBeTruthy()
    fireEvent.click(within(group).getByRole('radio', { name: 'Standard' }))
    expect(onChange).toHaveBeenCalledWith('standard')
  })
})
