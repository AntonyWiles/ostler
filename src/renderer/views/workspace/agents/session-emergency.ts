import type { HarnessSession } from '@shared/nexus-api'
import type { MenuEntry, useConfirm } from '../../../ui'
import { t } from '@shared/i18n'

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
      title: t('agents:sessionEmergency.stopAgent'),
      body: t('agents:sessionEmergency.stopsWhereStandsAgent'),
      confirmLabel: t('agents:sessionEmergency.stopAgent2'),
      tone: 'danger'
    })
    if (!ok) return
    void runHarnessAction(() => window.nexusAPI.stopEmbeddedHarnessSession(projectId, session.id))
  }

  const forceEnd = async () => {
    const ok = await confirm({
      title: t('agents:sessionEmergency.forceEndAgentRun', { sessionTitle: session.title }),
      body: t('agents:sessionEmergency.endsStraightAwayWithout'),
      confirmLabel: t('agents:sessionEmergency.forceEndRun'),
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
      label: t('agents:sessionEmergency.emergency'),
      items: [
        {
          label: t('agents:sessionEmergency.stopAgent2'),
          tone: 'danger',
          hint: t('agents:sessionEmergency.stopsWhereStandsAgent'),
          disabled: busy,
          onSelect: () => void stopAgent()
        },
        {
          label: t('agents:sessionEmergency.forceEnd'),
          tone: 'danger',
          hint: t('agents:sessionEmergency.useOnlyIfAgent'),
          disabled: busy,
          onSelect: () => void forceEnd()
        }
      ]
    }
  ]
}
