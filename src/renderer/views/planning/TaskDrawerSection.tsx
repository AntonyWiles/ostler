import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Icon } from '../../ui/icons'

/**
 * One part of the task drawer's body: a heading, optional actions and its
 * content. A collapsible section's heading is a button that shows or hides
 * the content (the agent run and verification, which most readers skip).
 */
export function TaskDrawerSection({
  title,
  description,
  actions,
  collapsible = false,
  defaultOpen = true,
  className,
  children
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
  className?: string
  children?: ReactNode
}) {
  const headingId = useId()
  const bodyId = useId()
  const [open, setOpen] = useState(defaultOpen)
  const shown = !collapsible || open
  return (
    <section
      className={['task-drawer__section', className].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      <div className="task-drawer__section-header">
        <h3 id={headingId} className="task-drawer__section-title">
          {collapsible ? (
            <button
              type="button"
              className="task-drawer__section-toggle"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen((current) => !current)}
            >
              <Icon icon={open ? ChevronDown : ChevronRight} />
              {title}
            </button>
          ) : (
            title
          )}
        </h3>
        {actions && shown && <div className="task-drawer__section-actions">{actions}</div>}
      </div>
      {description && shown && <p className="task-drawer__section-description">{description}</p>}
      {shown && (
        <div id={bodyId} className="task-drawer__section-body">
          {children}
        </div>
      )}
    </section>
  )
}
