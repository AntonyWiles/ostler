import { Icon, Check } from '../ui/icons'
import { VisuallyHidden } from '../ui'
import './WizardSteps.css'

/**
 * The step indicator of a stepped Dialog (design-system.md, "Dialogs"): one
 * numbered step per stage, the current one marked `aria-current="step"`, done
 * ones ticked. The plan wizard, the new-project wizard and project removal
 * share it.
 */
export function WizardSteps({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol className="wizard-steps" aria-label="Steps">
      {steps.map((name, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'next'
        return (
          <li
            key={name}
            className={`wizard-steps__step is-${state}`}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className="wizard-steps__number" aria-hidden="true">
              {state === 'done' ? <Icon icon={Check} /> : index + 1}
            </span>
            <span>{name}</span>
            {state === 'done' && <VisuallyHidden>(done)</VisuallyHidden>}
          </li>
        )
      })}
    </ol>
  )
}
