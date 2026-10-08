import { formatFileSize } from '@shared/format'

/**
 * A byte count in the largest unit that keeps it readable: whole bytes and
 * kilobytes, one decimal beyond that. There were three of these with three
 * different scales, so a database of the same size read differently depending
 * on which panel you were looking at. The units follow the active locale
 * (`formatFileSize`, P11.1).
 */
export function formatBytes(bytes: number): string {
  return formatFileSize(bytes)
}
