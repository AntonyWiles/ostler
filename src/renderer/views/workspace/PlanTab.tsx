import type { ProjectViewProps } from '../../navigation/view-props'
import { projectViewDescription } from '../../navigation/registry'
import { t } from '@shared/i18n'

/** The project's Plan (placeholder until the plan page is built). */
export function PlanTab(_props: ProjectViewProps) {
  return (
    <section aria-label={t('navigation:views.plan.label')}>
      <p>{projectViewDescription('plan')}</p>
    </section>
  )
}
