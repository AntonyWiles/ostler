/**
 * Whether a completion report's blockers field names a real blocker. Agents
 * write "none" or "n/a" when there is nothing outstanding; anything else is a
 * blocker a human has to look at. The one rule for the runner deciding a
 * session's outcome and the dispatcher deciding what it may auto-accept.
 */
export function reportHasBlockers(blockers: string | null | undefined): boolean {
  const text = (blockers ?? '').trim().toLowerCase()
  // "None. Assumption recorded: ..." is an agent with nothing blocking it that
  // also wrote down a note; only the leading word decides.
  return text !== '' && !/^(none|n\/a|no blockers?)(?![a-z])/.test(text)
}
