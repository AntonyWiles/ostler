import React from 'react'
import { createPortal } from 'react-dom'
import { DismissableScope, useDismissable } from '../hooks/useDismissable'

interface ModalBackdropProps {
  /** The existing backdrop class for this overlay; styling is unchanged. */
  className: string
  onClose: () => void
  /**
   * False while the overlay is saving or generating. Escape is still swallowed
   * so it cannot close whatever is stacked behind this.
   */
  canDismiss?: boolean
  /**
   * False for overlays holding unsaved edits. Escape still closes them -- see
   * useDismissable, which explains why the two gestures are treated
   * differently.
   */
  closeOnBackdrop?: boolean
  children: React.ReactNode
}

/**
 * The backdrop every Ostler overlay sits on, with Escape, click-outside and
 * focus restoration attached. Portalled to document.body, like every overlay
 * (ui/Portal), so it stacks above the status bar by z-index alone. Replaces
 * the bare `<div className="...-backdrop" role="presentation">` each modal
 * used to render for itself.
 */
export function ModalBackdrop({
  className,
  onClose,
  canDismiss = true,
  closeOnBackdrop = true,
  children
}: ModalBackdropProps) {
  const backdropProps = useDismissable(onClose, { canDismiss, closeOnBackdrop })
  return createPortal(
    <div className={className} role="presentation" {...backdropProps}>
      <DismissableScope of={backdropProps.ref}>{children}</DismissableScope>
    </div>,
    document.body
  )
}
