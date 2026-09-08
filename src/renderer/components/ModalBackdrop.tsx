import React from 'react'
import { useDismissable } from '../hooks/useDismissable'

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
 * The backdrop every Nexus overlay sits on, with Escape, click-outside and
 * focus restoration attached. Replaces the bare `<div className="...-backdrop"
 * role="presentation">` each modal used to render for itself.
 */
export function ModalBackdrop({
  className,
  onClose,
  canDismiss = true,
  closeOnBackdrop = true,
  children
}: ModalBackdropProps) {
  const backdropProps = useDismissable(onClose, { canDismiss, closeOnBackdrop })
  return (
    <div className={className} role="presentation" {...backdropProps}>
      {children}
    </div>
  )
}
