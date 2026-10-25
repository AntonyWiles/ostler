// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { TITLE_BAR_HEIGHT } from '@shared/ostler-api'
import { TitleBar } from '@renderer/shell/TitleBar'
import { overlayViewport } from '@renderer/ui/overlay/layer'
import { installOstlerApi } from '../fixtures/ostler-api'

const NOWHERE = { project: null, label: null }

describe('TitleBar', () => {
  beforeEach(() => {
    installOstlerApi()
  })

  it('publishes its height so overlays start below the strip', () => {
    const { unmount } = render(<TitleBar where={NOWHERE} />)
    expect(document.documentElement.style.getPropertyValue('--title-bar-height')).toBe(
      `${TITLE_BAR_HEIGHT}px`
    )
    unmount()
    expect(document.documentElement.style.getPropertyValue('--title-bar-height')).toBe('')
  })

  it('keeps pop-ups (menus, tooltips, tips) below the strip too', () => {
    expect(overlayViewport().top).toBe(0)
    const { unmount } = render(<TitleBar where={NOWHERE} />)
    expect(overlayViewport().top).toBe(TITLE_BAR_HEIGHT)
    unmount()
    expect(overlayViewport().top).toBe(0)
  })
})
