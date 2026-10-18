import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import type { RendererConfig } from '@shared/nexus-api'
import {
  FALLBACK_LEVEL,
  isShownAt,
  normalizeInterfaceLevel,
  type InterfaceLevel,
  type LevelledFeature
} from '@shared/interface-level'

/**
 * How much to show, for the renderer (docs/user-guide/26-how-much-to-show.md).
 * The rule itself is `@shared/interface-level`; this holds the person's level
 * and the one way to change it. A level is display only: changing it saves
 * `ui.interfaceLevel` and nothing else.
 */
export interface InterfaceLevelState {
  level: InterfaceLevel
  /** The automation API is on (D38): its settings show at every level. */
  automation: boolean
  /** Saves a new level; the whole app follows at once. */
  setLevel(level: InterfaceLevel): Promise<boolean>
}

/** Outside the provider (a component rendered on its own): Everything, as before levels. */
const EVERYTHING: InterfaceLevelState = {
  level: FALLBACK_LEVEL,
  automation: false,
  setLevel: async () => false
}

const InterfaceLevelContext = createContext<InterfaceLevelState>(EVERYTHING)

export function levelStateFromConfig(
  config: Partial<Pick<RendererConfig, 'ui' | 'automationApi'>>
): Pick<InterfaceLevelState, 'level' | 'automation'> {
  return {
    level: normalizeInterfaceLevel(config.ui?.interfaceLevel),
    automation: config.automationApi?.enabled === true
  }
}

/** Reads the level once, and again whenever main says a setting changed. */
export function InterfaceLevelProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(() => ({
    level: FALLBACK_LEVEL,
    automation: false
  }))

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const result = await window.nexusAPI.getConfig()
      if (!cancelled && result.ok) setState(levelStateFromConfig(result.value))
    }
    void load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.field === 'config') void load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const setLevel = useCallback(async (level: InterfaceLevel) => {
    setState((current) => ({ ...current, level }))
    const result = await window.nexusAPI.updateConfig({ ui: { interfaceLevel: level } })
    if (result.ok) setState(levelStateFromConfig(result.value))
    return result.ok
  }, [])

  const value = useMemo(() => ({ ...state, setLevel }), [state, setLevel])
  return <InterfaceLevelContext.Provider value={value}>{children}</InterfaceLevelContext.Provider>
}

/** A fixed level, for a component rendered on its own (tests, the component gallery). */
export function StaticInterfaceLevelProvider({
  level,
  automation = false,
  onChange,
  children
}: {
  level: InterfaceLevel
  automation?: boolean
  onChange?: (level: InterfaceLevel) => void
  children: ReactNode
}) {
  const value = useMemo<InterfaceLevelState>(
    () => ({
      level,
      automation,
      setLevel: async (next) => {
        onChange?.(next)
        return true
      }
    }),
    [level, automation, onChange]
  )
  return <InterfaceLevelContext.Provider value={value}>{children}</InterfaceLevelContext.Provider>
}

/** The person's level and the way to change it. */
export function useInterfaceLevel(): InterfaceLevelState {
  return useContext(InterfaceLevelContext)
}

/** The rule as a function: whether `feature` is offered, or shown because it is in use. */
export type LevelRule = (feature: LevelledFeature, inUse?: boolean) => boolean

/**
 * The rule as a function, for a list of menu items or fields that each ask:
 * `shown('task:start-date', Boolean(startDate))`.
 */
export function useLevelRule(): LevelRule {
  const { level } = useInterfaceLevel()
  return useCallback(
    (feature: LevelledFeature, inUse = false) => isShownAt(level, feature, inUse),
    [level]
  )
}

/**
 * Whether `feature` is offered at the person's level: the one rule in
 * `@shared/interface-level`. `inUse` (it holds data) always shows it.
 */
export function useShown(feature: LevelledFeature, inUse = false): boolean {
  return isShownAt(useInterfaceLevel().level, feature, inUse)
}
