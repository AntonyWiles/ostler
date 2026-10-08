// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ContextMenu, type MenuEntry } from '@renderer/ui'

function setup() {
  const onRename = vi.fn()
  const items: MenuEntry[] = [
    { label: 'Rename', onSelect: onRename },
    { label: 'Delete', onSelect: vi.fn(), disabled: true }
  ]
  render(
    <ContextMenu label="Task actions" items={items}>
      <button type="button">Task card</button>
    </ContextMenu>
  )
  return { onRename, target: screen.getByRole('button', { name: 'Task card' }) }
}

describe('ContextMenu', () => {
  it('opens a named menu on right-click', () => {
    const { target } = setup()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(fireEvent.contextMenu(target, { clientX: 10, clientY: 20 })).toBe(false)
    expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
  })

  it('opens on Shift+F10 and on the Menu key', () => {
    const { target } = setup()
    fireEvent.keyDown(target, { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.keyDown(target, { key: 'ContextMenu' })
    expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
  })

  it('ignores F10 without Shift', () => {
    const { target } = setup()
    fireEvent.keyDown(target, { key: 'F10' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('closes on Escape and runs a chosen item', () => {
    const { target, onRename } = setup()
    target.focus()
    fireEvent.contextMenu(target)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.contextMenu(target)
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename' }), { key: 'Enter' })
    expect(onRename).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
