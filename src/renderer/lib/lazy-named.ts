import { lazy, useState, type LazyExoticComponent } from 'react'

/**
 * A named export as a lazy component: its module, and everything only it
 * imports, become a chunk of their own that loads the first time it renders
 * (P9.1). Render it inside a `Suspense`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyNamed<Module extends Record<string, any>, Name extends keyof Module & string>(
  load: () => Promise<Module>,
  name: Name
): LazyExoticComponent<Module[Name]> {
  return lazy(async () => ({ default: (await load())[name] }))
}

/**
 * True from the first render where `value` is true, for good: a lazy panel
 * that opens and closes (a drawer) loads on first use, then stays mounted so
 * it can animate closed and open again at once.
 */
export function useLatch(value: boolean): boolean {
  const [latched, setLatched] = useState(value)
  if (value && !latched) setLatched(true)
  return latched || value
}
