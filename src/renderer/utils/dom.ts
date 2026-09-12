/**
 * Whether a keyboard event landed in something the user is typing into.
 * Every global shortcut handler has to ask this first, or a single-letter
 * shortcut fires while someone is halfway through a work item title.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}
