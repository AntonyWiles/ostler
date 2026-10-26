// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { cleanWhiteboardObject } from '@shared/whiteboard/model'
import {
  StyleBar,
  STYLE_BAR_INSET,
  styleBarPlacement
} from '@renderer/components/whiteboard/StyleBar'

/** Where the style bar goes, so it never covers the selection it is styling. */
describe('styleBarPlacement', () => {
  const bar = 40
  const need = bar + 2 * STYLE_BAR_INSET

  it('is at the top with nothing to avoid or before the board is laid out', () => {
    expect(styleBarPlacement(null, 600, bar)).toBe('top')
    expect(styleBarPlacement({ x: 0, y: 0, width: 50, height: 50 }, 0, bar)).toBe('top')
  })

  it('stays at the top when the selection is below it', () => {
    expect(styleBarPlacement({ x: 0, y: need, width: 50, height: 50 }, 600, bar)).toBe('top')
  })

  it('moves to the bottom when the selection is under the top', () => {
    expect(styleBarPlacement({ x: 0, y: need - 1, width: 50, height: 50 }, 600, bar)).toBe('bottom')
  })

  it('takes the side with more room when neither has enough', () => {
    expect(styleBarPlacement({ x: 0, y: 20, width: 50, height: 560 }, 600, bar)).toBe('top')
    expect(styleBarPlacement({ x: 0, y: 10, width: 50, height: 560 }, 600, bar)).toBe('bottom')
  })
})

describe('StyleBar', () => {
  const note = cleanWhiteboardObject({
    id: 'n',
    kind: 'note',
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    z: 1,
    text: 'Plan'
  })

  it('goes to the bottom of the board when the selection is at the top', () => {
    render(
      <StyleBar
        objects={[note]}
        onPick={vi.fn()}
        avoid={{ x: 0, y: 4, width: 200, height: 200 }}
        boardHeight={600}
      />
    )
    expect(screen.getByRole('toolbar', { name: 'Style' })).toHaveClass('wb-style-bar--bottom')
  })

  it('stays at the top when the selection is lower down', () => {
    render(
      <StyleBar
        objects={[note]}
        onPick={vi.fn()}
        avoid={{ x: 0, y: 300, width: 200, height: 200 }}
        boardHeight={600}
      />
    )
    expect(screen.getByRole('toolbar', { name: 'Style' })).toHaveClass('wb-style-bar--top')
  })
})
