/**
 * Starting text for new Library briefs and guides. Section lists come from
 * docs/plans/project-library.md.
 */

function template(sections: string[]): string {
  return sections.map((section) => `## ${section}\n\n`).join('\n')
}

export const LIBRARY_BRIEF_TEMPLATE = template([
  'Purpose',
  'Audience',
  'Goals and success measures',
  'Scope',
  'Out of scope',
  'Constraints',
  'Look and feel',
  'Deliverables',
  'Open questions'
])

export const LIBRARY_GUIDE_TEMPLATE = template([
  'Purpose',
  'Applies to',
  'Rules',
  'Do',
  "Don't",
  'Examples'
])
