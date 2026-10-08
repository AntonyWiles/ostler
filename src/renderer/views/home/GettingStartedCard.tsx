import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import type { GettingStartedStep, GettingStartedStepId } from '@shared/getting-started'
import { useHomeFeed } from '../../hooks/useHomeFeed'
import { settingsPath } from '../../navigation/paths'
import { shortcut } from '../../navigation/shortcuts'
import { useQuickAdd } from '../../components/quick-add/QuickAddProvider'
import {
  Button,
  Card,
  Icon,
  IconButton,
  Kbd,
  ProgressBar,
  VisuallyHidden,
  useToast
} from '../../ui'
import { Check, Circle, X } from '../../ui/icons'

/**
 * Home's getting-started checklist (P8.1). Main works out which steps are
 * done from real state and activity; the card only shows them, and a step's
 * link takes you where to do it. Clicking the card never ticks anything. It
 * hides when every step is done or when it is dismissed.
 */
export function GettingStartedCard() {
  const feed = useHomeFeed(() => window.nexusAPI.getGettingStarted())
  const { toast } = useToast()

  // Steps also tick from settings and activity, which main reports as `config`.
  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.field === 'config') void feed.reload()
      }),
    [feed.reload]
  )

  const list = feed.value
  if (!list || !list.visible) return null
  const required = list.steps.filter((step) => !step.optional)
  const done = required.filter((step) => step.done).length

  const dismiss = async () => {
    const result = await window.nexusAPI.dismissGettingStarted()
    if (result.ok) feed.setValue(result.value)
    else toast({ title: "Couldn't hide the checklist", body: result.error, tone: 'danger' })
  }

  return (
    <Card
      as="section"
      className="nexus-getting-started"
      aria-labelledby="nexus-getting-started-title"
    >
      <header className="nexus-getting-started__header">
        <div>
          <h2 id="nexus-getting-started-title">Getting started</h2>
          <p>Each step ticks itself off when you do it.</p>
        </div>
        <IconButton
          label="Hide getting started"
          icon={X}
          size="sm"
          onClick={() => void dismiss()}
        />
      </header>
      <ProgressBar
        label="Steps done"
        value={done}
        max={required.length}
        valueText={`${done} of ${required.length}`}
        showLabel
        tone="success"
      />
      <ol className="nexus-getting-started__steps">
        {list.steps.map((step) => (
          <li key={step.id} className={step.done ? 'is-done' : undefined}>
            <Icon icon={step.done ? Check : Circle} className="nexus-getting-started__mark" />
            <span className="nexus-getting-started__label">
              <StepLabel step={step} />
              {step.optional && (
                <span className="nexus-getting-started__optional"> (optional)</span>
              )}
              <VisuallyHidden>{step.done ? ', done' : ', not done yet'}</VisuallyHidden>
            </span>
            {!step.done && <StepAction id={step.id} />}
          </li>
        ))}
      </ol>
    </Card>
  )
}

function StepLabel({ step }: { step: GettingStartedStep }) {
  if (step.id === 'search')
    return (
      <>
        Find something with <Kbd shortcut={shortcut('palette').keys} />
      </>
    )
  return <>{step.label}</>
}

/** Where to do a step. Doing it there is what ticks it. */
function StepAction({ id }: { id: GettingStartedStepId }) {
  const quickAdd = useQuickAdd()
  switch (id) {
    case 'createTask':
      return (
        <Button size="sm" variant="ghost" onClick={() => quickAdd.open()}>
          Add a task
        </Button>
      )
    case 'dueDate':
      return <span className="nexus-getting-started__how">Open a task and set its due date</span>
    case 'tryView':
      return (
        <span className="nexus-getting-started__how">Use the tabs at the top of a project</span>
      )
    case 'search':
      return null
    case 'backups':
      return <Link to={settingsPath('data')}>Settings › Data</Link>
    case 'ai':
      return <Link to={settingsPath('ai')}>Settings › AI</Link>
  }
}
