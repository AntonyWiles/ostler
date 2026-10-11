// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TITLE_BAR_HEIGHT } from '@shared/nexus-api'
import { TitleBar } from '@renderer/shell/TitleBar'

const NOWHERE = { project: null, label: null }

describe('TitleBar', () => {
  it('publishes its height so overlays start below the strip', () => {
    const { unmount } = render(<TitleBar where={NOWHERE} />)
    expect(document.documentElement.style.getPropertyValue('--title-bar-height')).toBe(
      `${TITLE_BAR_HEIGHT}px`
    )
    unmount()
    expect(document.documentElement.style.getPropertyValue('--title-bar-height')).toBe('')
  })
})
