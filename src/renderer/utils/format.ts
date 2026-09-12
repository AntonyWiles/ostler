/**
 * A byte count in the largest unit that keeps it readable: whole bytes and
 * kilobytes, one decimal beyond that. There were three of these with three
 * different scales, so a database of the same size read differently depending
 * on which panel you were looking at.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}
