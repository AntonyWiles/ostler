import { BRAND } from '@shared/brand'
import { ADVANCED_DEMO_TEMPLATE_ID, SAMPLE_TEMPLATE_ID } from '@shared/ostler-api'
import type { RendererProject } from '@shared/ostler-api'

/**
 * The two demo projects: the simple one, a weekend away (the sample project,
 * P5.8, where the tips and walkthrough run), and the advanced one, a café
 * refit with the features and settings the simple one leaves out.
 */
export type DemoKind = 'simple' | 'advanced'

export const DEMO_PROJECTS: Record<DemoKind, { templateId: string; name: string }> = {
  simple: { templateId: SAMPLE_TEMPLATE_ID, name: BRAND.sampleProjectName },
  advanced: { templateId: ADVANCED_DEMO_TEMPLATE_ID, name: BRAND.advancedDemoProjectName }
}

/** A demo project is the one with its name; removed or archived, it is no longer offered. */
export function isDemoProject(
  project: Pick<RendererProject, 'enabled' | 'name'>,
  kind: DemoKind
): boolean {
  return project.enabled && project.name === DEMO_PROJECTS[kind].name
}

/** The sample project (P5.8): the simple demo. */
export function isSampleProject(project: Pick<RendererProject, 'enabled' | 'name'>): boolean {
  return isDemoProject(project, 'simple')
}
