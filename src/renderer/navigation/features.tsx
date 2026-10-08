import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { RendererConfig, RendererProject } from '@shared/nexus-api'
import { isAiConfigured } from '@shared/ai-configured'
import { projectFolder } from '@shared/project-folder'
import { projectAiAccess } from '@shared/ai-profile'
import type { ViewContext } from './registry'

/**
 * The feature switches every view's `isAvailable` reads (information-
 * architecture.md, "Progressive disclosure"). Components ask
 * `features.agents` and `features.ai`, never the config fields.
 */
export interface Features {
  /** "Use AI agents": `config.harness.enabled` (D10), not a second flag. */
  agents: boolean
  /**
   * A model plus a key, or a keyless local provider (`isAiConfigured`). Inside
   * a project (`ProjectFeaturesProvider`) also false while "Nexus AI can read
   * this project" is off, so every AI control there hides by the one switch.
   */
  ai: boolean
  /** Inside a project: AI is set up, but this project is kept out of it. */
  aiKeptOut?: boolean
  /**
   * Inside a project: whether its AI plans for coding agents ('software') or
   * people ('general'), `projectAiProfile` as main works it out. Unknown
   * (undefined) until read.
   */
  aiProfile?: 'software' | 'general'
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

/**
 * The switches inside one project: AI goes off while the project is kept out
 * of it, and the project's AI profile is known. Wraps a project's workspace.
 */
export function ProjectFeaturesProvider({
  project,
  children
}: {
  project: Pick<RendererProject, 'id' | 'path' | 'aiAccess' | 'aiProfile'>
  children: ReactNode
}) {
  const features = useFeatures()
  const [aiProfile, setAiProfile] = useState<'software' | 'general' | undefined>(undefined)
  const access = projectAiAccess(project)

  useEffect(() => {
    let cancelled = false
    void window.nexusAPI.getProjectAISettings(project.id).then((result) => {
      if (!cancelled && result.ok) setAiProfile(result.value.profile)
    })
    return () => {
      cancelled = true
    }
  }, [project.id, project.path, project.aiProfile])

  const value = useMemo<Features>(
    () => ({
      ...features,
      ai: features.ai && access,
      aiKeptOut: features.ai && !access,
      aiProfile
    }),
    [features, access, aiProfile]
  )
  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>
}

/** "Plan and split" writes tasks for coding agents: software projects with agents on (P7.1). */
export function canPlanAndSplit(features: Features): boolean {
  return features.ai && features.agents && features.aiProfile === 'software'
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
