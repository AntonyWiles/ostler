import { t } from './i18n'

/**
 * Starting text for new Library briefs and guides. Section lists come from
 * docs/plans/project-library.md.
 */

function template(sections: string[]): string {
  return sections.map((section) => `## ${section}\n\n`).join('\n')
}

const BRIEF_SECTIONS = [
  'purpose',
  'audience',
  'goals',
  'scope',
  'outOfScope',
  'constraints',
  'lookAndFeel',
  'deliverables',
  'openQuestions'
] as const

const GUIDE_SECTIONS = ['purpose', 'appliesTo', 'rules', 'do', 'dont', 'examples'] as const

/** A new brief's headings, in the interface language. */
export function libraryBriefTemplate(): string {
  return template(BRIEF_SECTIONS.map((id) => t(`library:templates.brief.${id}`)))
}

/** A new guide's headings, in the interface language. */
export function libraryGuideTemplate(): string {
  return template(GUIDE_SECTIONS.map((id) => t(`library:templates.guide.${id}`)))
}
