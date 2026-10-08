import type { EstimateUnit, PlanningWorkItemStatus } from '@shared/nexus-api'
import { parseIsoDate } from '../../../ui'

/** "8 Oct", from `YYYY-MM-DD`. */
export function shortDate(iso: string): string {
  const date = parseIsoDate(iso)
  return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : iso
}

/** "points" or "hours". */
export const unitWord = (unit: EstimateUnit): string => (unit === 'hours' ? 'hours' : 'points')

/**
 * Cumulative flow, bottom first: Done on the axis so its growth reads as
 * the floor rising, then the statuses work passes through backwards. Each
 * status keeps one chart slot everywhere.
 */
export const FLOW_ORDER: ReadonlyArray<{ status: PlanningWorkItemStatus; color: number }> = [
  { status: 'done', color: 3 },
  { status: 'review', color: 2 },
  { status: 'blocked', color: 4 },
  { status: 'active', color: 5 },
  { status: 'ready', color: 1 },
  { status: 'backlog', color: 6 }
]
