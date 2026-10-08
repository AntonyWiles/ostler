import type { HarnessSession } from '@shared/nexus-api'
import type { MenuEntry, useConfirm } from '../../../ui'

type Confirm = ReturnType<typeof useConfirm>
type RunAction = (action: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>

/**
 * A running agent's emergency actions, Stop agent and Force end: one wording
 * and one confirmation wherever a running session shows them (the Agents
 * view's Running now and the session dialog). `afterForceEnd` lets a dialog
 * close once the run is gone.
 */
export function sessionEmergencyEntries({
  projectId,
  session,
  confirm,
  runHarnessAction,
  busy,
  afterForceEnd
}: {
  projectId: string
  session: Pick<HarnessSession, 'id' | 'title'>
  confirm: Confirm
  runHarnessAction: RunAction
  busy: boolean
  afterForceEnd?: () => void
}): MenuEntry[] {
  const stopAgent = async () => {
    const ok = await confirm({
      title: 'Stop this agent?',
      body: 'It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them.',
      confirmLabel: 'Stop agent',
      tone: 'danger'
    })
    if (!ok) return
    void runHarnessAction(() => window.nexusAPI.stopEmbeddedHarnessSession(projectId, session.id))
  }

  const forceEnd = async () => {
    const ok = await confirm({
      title: `Force end the agent run "${session.title}"?`,
      body: 'It ends straight away without the agent finishing up. Use this only if the agent run is stuck.',
      confirmLabel: 'Force end run',
      tone: 'danger'
    })
    if (!ok) return
    const ended = await runHarnessAction(() =>
      window.nexusAPI.forceEndHarnessSession(projectId, session.id)
    )
    if (ended) afterForceEnd?.()
  }

  return [
    {
      type: 'group',
      label: 'Emergency',
      items: [
        {
          label: 'Stop agent',
          tone: 'danger',
          hint: 'It stops where it stands. Its agent workspace and anything it already committed are kept, so you can still review, accept or discard them.',
          disabled: busy,
          onSelect: () => void stopAgent()
        },
        {
          label: 'Force end',
          tone: 'danger',
          hint: 'Use this only if the agent run is stuck.',
          disabled: busy,
          onSelect: () => void forceEnd()
        }
      ]
    }
  ]
}
