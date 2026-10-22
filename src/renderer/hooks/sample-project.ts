import { BRAND } from '@shared/brand'
import { ADVANCED_DEMO_TEMPLATE_ID, SAMPLE_TEMPLATE_ID } from '@shared/ostler-api'
import type { DemoKind, RendererProject, Result } from '@shared/ostler-api'

export type { DemoKind }

/**
 * The two demo projects, always added together: the simple one, a weekend
 * away (the sample project, P5.8, where the tips and walkthrough run), and
 * the advanced one, a café refit with the features and settings the simple
 * one leaves out.
 */
export const DEMO_PROJECTS: Record<DemoKind, { templateId: string; name: string }> = {
  simple: { templateId: SAMPLE_TEMPLATE_ID, name: BRAND.sampleProjectName },
  advanced: { templateId: ADVANCED_DEMO_TEMPLATE_ID, name: BRAND.advancedDemoProjectName }
}

export const DEMO_KINDS = Object.keys(DEMO_PROJECTS) as DemoKind[]

/**
 * A demo project is one main marked when it made it from the demo's package
 * (`demo`), whatever it is called now; archived, it is no longer offered.
 * Leave `kind` out for either demo.
 */
export function isDemoProject(
  project: Pick<RendererProject, 'enabled' | 'demo'>,
  kind?: DemoKind
): boolean {
  return project.enabled && !!project.demo && (kind === undefined || project.demo === kind)
}

/** The sample project (P5.8): the simple demo. */
export function isSampleProject(project: Pick<RendererProject, 'enabled' | 'demo'>): boolean {
  return isDemoProject(project, 'simple')
}

/**
 * Adds whichever demo projects `projects` lacks, from their built-in
 * packages, with no folder; returns both, by kind. The one way demos are
 * made: the welcome, New project, Home and the command palette all add both.
 */
export async function addDemoProjects(
  projects: readonly RendererProject[]
): Promise<Result<Record<DemoKind, RendererProject>>> {
  const made: Partial<Record<DemoKind, RendererProject>> = {}
  for (const kind of DEMO_KINDS) {
    const existing = projects.find((project) => isDemoProject(project, kind))
    if (existing) {
      made[kind] = existing
      continue
    }
    const demo = DEMO_PROJECTS[kind]
    const result = await window.ostlerAPI.createProject({
      name: demo.name,
      color: '',
      tags: [],
      notes: '',
      folder: null,
      templateId: demo.templateId
    })
    if (!result.ok) return result
    made[kind] = result.value.project
  }
  return { ok: true, value: made as Record<DemoKind, RendererProject> }
}
