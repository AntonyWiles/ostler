import type { ProjectTemplateSummary } from '@shared/nexus-api'
import { plural } from '@shared/plural'
import { Icon, Radio, RadioGroup } from '../ui'
import { TEMPLATE_ICON_GLYPHS } from './template-icons'
import './TemplatePicker.css'

/** What a template holds, in words: "3 milestones, 12 tasks". */
export function templateContents(template: ProjectTemplateSummary): string {
  const parts = [plural(template.milestoneCount, 'milestone'), plural(template.taskCount, 'task')]
  return template.taskCount === 0 && template.milestoneCount === 0 ? 'Empty' : parts.join(', ')
}

/**
 * The new-project wizard's template choice (P5.8): each template with its
 * description, and the chosen one's contents, its first few tasks listed.
 */
export function TemplatePicker({
  templates,
  value,
  onChange
}: {
  templates: ProjectTemplateSummary[]
  value: string | null
  onChange: (templateId: string) => void
}) {
  const selected = templates.find((template) => template.id === value) ?? null
  return (
    <div className="nexus-template-picker">
      <RadioGroup legend="Choose a template" className="nexus-template-picker__list">
        {templates.map((template, index) => (
          <Radio
            key={template.id}
            name="new-project-template"
            label={
              <span className="nexus-template-picker__name">
                <Icon icon={TEMPLATE_ICON_GLYPHS[template.icon]} />
                {template.name}
              </span>
            }
            hint={template.description}
            checked={template.id === value}
            onChange={() => onChange(template.id)}
            data-autofocus={index === 0 ? true : undefined}
          />
        ))}
      </RadioGroup>
      {selected && (
        <section
          className="nexus-template-picker__preview"
          aria-label={`${selected.name} contents`}
        >
          <h3 className="nexus-template-picker__title">{selected.name}</h3>
          <p className="nexus-template-picker__counts">{templateContents(selected)}</p>
          {selected.firstTasks.length > 0 && (
            <>
              <p className="nexus-template-picker__label">First tasks</p>
              <ul className="nexus-template-picker__tasks">
                {selected.firstTasks.map((title, index) => (
                  <li key={`${index}:${title}`}>{title}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  )
}
