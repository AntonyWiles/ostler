import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ProjectViewProps } from '../../navigation/view-props'
import { DecisionsPanel } from '../planning/DecisionsPanel'

/**
 * The project's decision log. `?decision=<id>` (a search result, P5.7) opens
 * that decision once the log has loaded.
 */
export function DecisionsTab({ ws }: ProjectViewProps) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('decision')
  useEffect(() => {
    if (!requested) return
    const decision = ws.decisions.find((candidate) => candidate.id === requested)
    if (!decision && ws.loading) return
    if (decision) ws.openDecisionEdit(decision)
    const next = new URLSearchParams(params)
    next.delete('decision')
    setParams(next, { replace: true })
    // Runs when the requested decision can be found.
  }, [requested, ws.decisions, ws.loading])
  return <DecisionsPanel ws={ws} />
}
