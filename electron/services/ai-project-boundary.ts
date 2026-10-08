import { BRAND } from '@shared/brand'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// The product's own names come from the brand module, so a rename keeps the
// boundary rejecting output about the product itself.
const PRODUCT_NAME_PATTERN = new RegExp(
  `\\b(?:${[BRAND.fullName, BRAND.aiName, BRAND.name].map(escapeRegExp).join('|')})\\b`,
  'i'
)

const SELF_MANAGEMENT_PATTERNS: RegExp[] = [
  PRODUCT_NAME_PATTERN,
  /\bknowledge tab\b/i,
  /\bproject overview(?: page)?\b/i,
  /\bplanning page\b/i,
  /\bforce[- ]release\b/i,
  /\bbootstrap token\b/i,
  /\bharness (?:session|task|queue|token|api|route|workspace)\b/i,
  /\bagent session management\b/i,
  /\bsession (?:claim|reservation|force[- ]release)\b/i
]

// These fields document how an AI arrived at a recommendation; they are not
// the recommendation's scope. In particular, next-task evidence is explicitly
// allowed to cite a Nexus database or harness record, so scanning it produces
// false positives for valid destination-project work.
const NON_SCOPE_FIELDS = new Set([
  'evidence',
  // Library items that fed a draft: their titles are the owner's own words.
  'sources',
  'rationale',
  // Exclusions: the prompt tells the model Nexus is never the subject, and it
  // dutifully lists "Nexus tooling" here. Naming Nexus as out of scope is the
  // boundary being kept, not broken.
  'outOfScope',
  'assumptions',
  'warnings',
  'evidenceSummary',
  'reviewNotes',
  'generatedAt',
  'provider',
  'model',
  'schemaVersion',
  'promptVersion'
])

function scopeText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(scopeText).join(' ')
  if (!value || typeof value !== 'object') return ''
  return Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !NON_SCOPE_FIELDS.has(key))
    .map(([, nested]) => scopeText(nested))
    .join(' ')
}

/** Prevents the built-in coordinator from turning its own UI/harness into destination-project work. */
export function containsNexusSelfManagement(value: unknown): boolean {
  const text = scopeText(value)
  return SELF_MANAGEMENT_PATTERNS.some((pattern) => pattern.test(text))
}

export function assertDestinationProjectOutput(value: unknown): void {
  if (containsNexusSelfManagement(value)) {
    throw new Error(
      'AI output was rejected because it described Nexus itself instead of the destination project. No draft was stored.'
    )
  }
}
