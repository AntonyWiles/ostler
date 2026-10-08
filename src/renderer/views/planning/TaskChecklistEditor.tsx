import { useEffect, useRef } from 'react'
import { Button, IconButton, TextField } from '../../ui'
import { ChevronDown, ChevronUp, Plus, Trash2 } from '../../ui/icons'

/**
 * The checklist (stored as a task's acceptance criteria) as a list of rows:
 * add, reorder and delete, rather than one line per entry in a textarea.
 * Enter in a row adds the next one. Blank rows are dropped when the task is
 * saved.
 */
export function TaskChecklistEditor({
  items,
  onChange
}: {
  items: string[]
  onChange: (items: string[]) => void
}) {
  const inputs = useRef<Array<HTMLInputElement | null>>([])
  const focusNext = useRef<number | null>(null)

  useEffect(() => {
    if (focusNext.current === null) return
    inputs.current[focusNext.current]?.focus()
    focusNext.current = null
  })

  const insertAt = (index: number) => {
    focusNext.current = index
    onChange([...items.slice(0, index), '', ...items.slice(index)])
  }
  const move = (from: number, to: number) => {
    const next = [...items]
    const [entry] = next.splice(from, 1)
    next.splice(to, 0, entry)
    focusNext.current = to
    onChange(next)
  }
  const remove = (index: number) => {
    focusNext.current = Math.min(index, items.length - 2)
    onChange(items.filter((_, position) => position !== index))
  }

  return (
    <div className="task-checklist">
      {items.length > 0 && (
        <ol className="task-checklist__rows">
          {items.map((entry, index) => (
            <li key={index} className="task-checklist__row">
              <TextField
                ref={(node) => {
                  inputs.current[index] = node
                }}
                label={`Checklist item ${index + 1}`}
                hideLabel
                value={entry}
                placeholder="Something to check"
                onChange={(event) =>
                  onChange(
                    items.map((current, position) =>
                      position === index ? event.target.value : current
                    )
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    insertAt(index + 1)
                  }
                }}
              />
              <IconButton
                size="sm"
                icon={ChevronUp}
                label={`Move item ${index + 1} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              />
              <IconButton
                size="sm"
                icon={ChevronDown}
                label={`Move item ${index + 1} down`}
                disabled={index === items.length - 1}
                onClick={() => move(index, index + 1)}
              />
              <IconButton
                size="sm"
                icon={Trash2}
                label={`Delete item ${index + 1}`}
                onClick={() => remove(index)}
              />
            </li>
          ))}
        </ol>
      )}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => insertAt(items.length)}>
        Add item
      </Button>
    </div>
  )
}
