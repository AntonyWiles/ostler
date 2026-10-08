/**
 * "1 task", "2 tasks": a count with its noun (writing rules: never
 * "task(s)"). One helper, so P11.1 can translate plurals in one place.
 */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}
