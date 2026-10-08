import { BRAND } from './brand'
import { projectFolder } from './project-folder'

/**
 * Per-project Nexus AI settings (P7.1): whether Nexus AI may read the project
 * at all, and whether its planning prompts write tasks for coding agents
 * (software) or for people (general).
 */

export const AI_PROFILE_SETTINGS = ['auto', 'software', 'general'] as const
/** "Auto" follows the project; the other two override it. */
export type AiProfileSetting = (typeof AI_PROFILE_SETTINGS)[number]
export type AiProfile = 'software' | 'general'

interface ProjectAiFields {
  path: string | null
  /** "Nexus AI can read this project". Config migration 8 writes true; absent means true. */
  aiAccess?: boolean
  aiProfile?: AiProfileSetting
}

/** Whether Nexus AI may read this project. The one test every AI gate uses. */
export function projectAiAccess(project: Pick<ProjectAiFields, 'aiAccess'>): boolean {
  return project.aiAccess !== false
}

/**
 * Software when the project has a linked folder that is a Git repository,
 * otherwise general, unless the project setting chooses one.
 */
export function projectAiProfile(
  project: ProjectAiFields,
  gitState: { isGitRepo: boolean } | null
): AiProfile {
  if (project.aiProfile === 'software' || project.aiProfile === 'general') return project.aiProfile
  return projectFolder(project) !== null && gitState?.isGitRepo === true ? 'software' : 'general'
}

/** What Nexus AI says when a project is kept out of AI. */
export const AI_PROJECT_REFUSED = `${BRAND.aiName} can't read this project. Turn on "${BRAND.aiName} can read this project" in its settings to use AI here.`
