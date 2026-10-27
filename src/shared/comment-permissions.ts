import type { PlanningComment, ShareRole } from './ostler-api'

/** What a person may do with one comment. */
export interface CommentPermissions {
  quote: boolean
  pin: boolean
  edit: boolean
  delete: boolean
}

/**
 * The one rule for comments, by the person's role in a shared project (`null` for a project that
 * is not shared, where the person is its only member). Everyone who can write may quote. Owners
 * and Editors may pin any comment. A comment is edited by its author alone, and deleted by its
 * author or an Owner. A Viewer may do none of it (their PC's database refuses the writes anyway).
 * A comment by the automation API or a rule has no person: an Owner or an unshared project's
 * person may delete it; nobody edits it.
 */
export function commentPermissions(
  role: ShareRole | null,
  comment: Pick<PlanningComment, 'authorKind' | 'authorPersonId'>,
  myPersonId: string | null
): CommentPermissions {
  if (role === 'viewer') return { quote: false, pin: false, edit: false, delete: false }
  const sharing = role !== null
  const mine = comment.authorKind === 'human' && (!sharing || comment.authorPersonId === myPersonId)
  const owner = role === 'owner' || !sharing
  return { quote: true, pin: true, edit: mine, delete: mine || owner }
}
