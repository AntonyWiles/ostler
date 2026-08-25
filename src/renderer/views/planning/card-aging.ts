import { formatDistance } from 'date-fns'

export function formatTimeInColumn(changedAt: number, now: number): string {
  return `${formatDistance(changedAt, now)} in column`
}

export function isAgedInColumn(
  changedAt: number,
  now: number,
  thresholdMs = 3 * 86400000
): boolean {
  return now - changedAt >= thresholdMs
}
