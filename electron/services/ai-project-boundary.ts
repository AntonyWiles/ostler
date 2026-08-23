const SELF_MANAGEMENT_PATTERNS: RegExp[] = [
  /\bnexus(?: dashboard)?\b/i,
  /\bknowledge tab\b/i,
  /\bproject overview(?: page)?\b/i,
  /\bplanning page\b/i,
  /\bforce[- ]release\b/i,
  /\bbootstrap token\b/i,
  /\bharness (?:session|task|queue|token|api|route|workspace)\b/i,
  /\bagent session management\b/i,
  /\bsession (?:claim|reservation|force[- ]release)\b/i
]

/** Prevents the built-in coordinator from turning its own UI/harness into destination-project work. */
export function containsNexusSelfManagement(value: unknown): boolean {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return SELF_MANAGEMENT_PATTERNS.some((pattern) => pattern.test(text))
}

export function assertDestinationProjectOutput(value: unknown): void {
  if (containsNexusSelfManagement(value)) {
    throw new Error(
      'AI output was rejected because it described Nexus itself instead of the destination project. No draft was stored.'
    )
  }
}
