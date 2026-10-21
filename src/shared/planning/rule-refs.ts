import type { PlanningFieldValue } from '../ostler-api/field-types'
import type { PlanningRuleAction, PlanningRuleCondition } from '../ostler-api/rule-types'

/**
 * How a rule's references are swapped (R6.2): ids for a project file's refs
 * on export, refs for the new project's ids on import. Each returns undefined
 * when the other side has no match.
 */
export interface RuleRefSwaps {
  person: (id: string) => string | undefined
  milestone: (id: string) => string | undefined
  field: (
    fieldId: string,
    value: PlanningFieldValue
  ) => { fieldId: string; value: PlanningFieldValue } | undefined
}

/**
 * A rule's conditions and actions with every reference swapped, or null when
 * one has no match: such a rule is left out rather than changed in meaning.
 * Null references ("nobody", "no milestone") stay null.
 */
export function swapRuleRefs(
  rule: { conditions: PlanningRuleCondition[]; actions: PlanningRuleAction[] },
  swaps: RuleRefSwaps
): { conditions: PlanningRuleCondition[]; actions: PlanningRuleAction[] } | null {
  let missing = false
  const swap = (id: string | null, by: (id: string) => string | undefined): string | null => {
    if (id === null) return null
    const found = by(id)
    if (found === undefined) missing = true
    return found ?? null
  }
  const conditions = rule.conditions.map((condition): PlanningRuleCondition => {
    switch (condition.kind) {
      case 'assignee':
        return { ...condition, personId: swap(condition.personId, swaps.person) }
      case 'milestone':
        return { ...condition, milestoneId: swap(condition.milestoneId, swaps.milestone) }
      case 'field': {
        const swapped = swaps.field(condition.fieldId, condition.value)
        if (!swapped) {
          missing = true
          return condition
        }
        return { ...condition, ...swapped }
      }
      default:
        return condition
    }
  })
  const actions = rule.actions.map((action): PlanningRuleAction => {
    switch (action.kind) {
      case 'setAssignee':
        return { ...action, personId: swap(action.personId, swaps.person) }
      case 'setMilestone':
        return { ...action, milestoneId: swap(action.milestoneId, swaps.milestone) }
      default:
        return action
    }
  })
  return missing ? null : { conditions, actions }
}
