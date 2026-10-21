import { BRAND } from '@shared/brand'
import type { RendererProject } from '@shared/ostler-api'

/** The sample project (P5.8) is the one with its name; removed or archived, it is no longer offered. */
export function isSampleProject(project: Pick<RendererProject, 'enabled' | 'name'>): boolean {
  return project.enabled && project.name === BRAND.sampleProjectName
}
