/**
 * What to say aloud when agent runs change (P9.2): the running sessions
 * before and after a refresh, compared. Pure, so the words are tested once.
 */

export interface RunSnapshot {
  title: string
  projectName: string
  status: 'active' | 'blocked' | 'done'
}

/** Sessions by id. */
export type RunSnapshots = ReadonlyMap<string, RunSnapshot>

function runName(run: RunSnapshot): string {
  return run.title ? `"${run.title}" in ${run.projectName}` : `a run in ${run.projectName}`
}

export function agentRunAnnouncements(before: RunSnapshots, after: RunSnapshots): string[] {
  const messages: string[] = []
  for (const [id, run] of after) {
    const previous = before.get(id)
    if (!previous) messages.push(`Agent started ${runName(run)}.`)
    else if (previous.status !== run.status && run.status === 'blocked')
      messages.push(`Agent is blocked on ${runName(run)}.`)
    else if (previous.status !== run.status && run.status === 'active')
      messages.push(`Agent resumed ${runName(run)}.`)
  }
  for (const [id, run] of before) {
    if (!after.has(id)) messages.push(`Agent run ended: ${runName(run)}.`)
  }
  return messages
}
