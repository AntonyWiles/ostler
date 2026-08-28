/**
 * The `harness-session-{id}` element only exists in the Sessions sub-tab's DOM.
 * Callers must switch to that sub-tab first; this waits a tick for it to mount
 * before scrolling, since the tab switch (a query-param update) re-renders async.
 */
export function scrollToHarnessSession(sessionId: string): void {
  window.setTimeout(() => {
    document
      .getElementById(`harness-session-${sessionId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, 50)
}
