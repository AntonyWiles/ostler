import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'
import { Radio, RadioGroup } from '../ui'
import { DEMO_PROJECTS, type DemoKind } from '../hooks/sample-project'

/**
 * Which demo project to start from, shown once "Explore a demo project" is
 * chosen (the welcome and the New project wizard): the simple weekend away,
 * or the advanced café refit.
 */
export function DemoChoice({
  value,
  onChange
}: {
  value: DemoKind
  onChange: (kind: DemoKind) => void
}) {
  return (
    <RadioGroup legend={t('projects:demoChoice.whichDemo')}>
      <Radio
        name="demo-choice"
        label={t('projects:demoChoice.simple')}
        hint={t('projects:demoChoice.simpleHint', {
          name: DEMO_PROJECTS.simple.name,
          brand: BRAND.name
        })}
        checked={value === 'simple'}
        onChange={() => onChange('simple')}
      />
      <Radio
        name="demo-choice"
        label={t('projects:demoChoice.advanced')}
        hint={t('projects:demoChoice.advancedHint', { name: DEMO_PROJECTS.advanced.name })}
        checked={value === 'advanced'}
        onChange={() => onChange('advanced')}
      />
    </RadioGroup>
  )
}
