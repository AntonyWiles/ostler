export const ALLOWLIST: Record<string, string>
export const TEXT_PROPS: Set<string>
export function jsxText(raw: string): string
export function checkRendererSource(
  source: string,
  file?: string
): { line: number; message: string }[]
export function keysInSource(
  source: string,
  file?: string
): { exact: Set<string>; prefixes: Set<string> }
export function check(options?: { root?: string; locales?: string }): {
  errors: string[]
  warnings: string[]
}
