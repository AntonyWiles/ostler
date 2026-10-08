import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { RendererConfig, RendererProject } from '@shared/nexus-api'
import { isAiConfigured } from '@shared/ai-configured'
import { projectFolder } from '@shared/project-folder'
import type { ViewContext } from './registry'

/**
 * The feature switches every view's `isAvailable` reads (information-
 * architecture.md, "Progressive disclosure"). Components ask
 * `features.agents` and `features.ai`, never the config fields.
 */
export interface Features {
  /** "Use AI agents": `config.harness.enabled` (D10), not a second flag. */
  agents: boolean
  /** A model plus a key, or a keyless local provider (`isAiConfigured`). */
  ai: boolean
  /** False until the config has been read: nothing is hidden for good before then. */
  loaded: boolean
}

const NOT_LOADED: Features = { agents: false, ai: false, loaded: false }

export function featuresFromConfig(config: Pick<RendererConfig, 'harness' | 'ai'>): Features {
  return { agents: config.harness.enabled, ai: isAiConfigured(config.ai), loaded: true }
}

const FeaturesContext = createContext<Features>(NOT_LOADED)

/** Reads the config once, and again whenever main says a setting changed. */
export function FeaturesProvider({ children }: { children: ReactNode }) {
  const [features, setFeatures] = useState<Features>(NOT_LOADED)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const result = await window.nexusAPI.getConfig()
      if (!cancelled && result.ok) setFeatures(featuresFromConfig(result.value))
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

  return <FeaturesContext.Provider value={features}>{children}</FeaturesContext.Provider>
}

/** Fixed switches, for a component rendered on its own (tests, the component gallery). */
export function StaticFeaturesProvider({
  value,
  children
}: {
  value: Pick<Features, 'agents' | 'ai'>
  children: ReactNode
}) {
  return (
    <FeaturesContext.Provider value={{ ...value, loaded: true }}>
      {children}
    </FeaturesContext.Provider>
  )
}

/** The app's feature switches. */
export function useFeatures(): Features {
  return useContext(FeaturesContext)
}

/** The context a view's `isAvailable` reads, for one project or none. */
export function viewContext(
  features: Features,
  project?: Pick<RendererProject, 'path'> | null
): ViewContext {
  return {
    hasFolder: project ? projectFolder(project) !== null : false,
    agents: features.agents,
    ai: features.ai
  }
}

/** `viewContext` for a project, memoised. */
export function useViewContext(project?: Pick<RendererProject, 'path'> | null): ViewContext {
  const features = useFeatures()
  const path = project?.path ?? null
  return useMemo(
    () => viewContext(features, project ? { path } : null),
    [features, project ? 1 : 0, path]
  )
}
