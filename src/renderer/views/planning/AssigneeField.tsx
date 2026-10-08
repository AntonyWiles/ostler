import { useState } from 'react'
import type { Person } from '@shared/nexus-api'
import { Avatar, Button, Combobox, type ComboboxOption } from '../../ui'
import { usePeople } from '../../context/PeopleContext'

const UNASSIGNED = ''

/** A person's avatar: their colour and initials. */
export function PersonAvatar({ person, size = 'sm' }: { person: Person; size?: 'sm' | 'md' }) {
  return <Avatar name={person.name} initials={person.initials} color={person.color} size={size} />
}

/**
 * Who is doing a task (P5.1): a Combobox of people with their avatars, with
 * "Assign to me" one click away and "Add person" for a name that is not on
 * the list. Archived people are not offered, but a task already assigned to
 * one keeps showing them.
 */
export function AssigneeField({
  value,
  onChange,
  label = 'Assignee',
  className
}: {
  value: string | null
  onChange: (personId: string | null) => void
  label?: string
  className?: string
}) {
  const people = usePeople()
  const [error, setError] = useState<string | null>(null)
  const current = value ? people.byId.get(value) : undefined
  const offered = current?.archivedAt ? [...people.active, current] : people.active

  const options: ComboboxOption[] = [
    { value: UNASSIGNED, label: 'Unassigned' },
    ...offered.map((person) => ({
      value: person.id,
      label: person.isMe ? `${person.name} (you)` : person.name,
      description: person.archivedAt ? 'Archived' : undefined,
      prefix: <PersonAvatar person={person} />
    }))
  ]

  const addPerson = async (name: string) => {
    setError(null)
    try {
      const person = await people.createPerson({ name })
      onChange(person.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add that person')
    }
  }

  return (
    <div className={['assignee-field', className].filter(Boolean).join(' ')}>
      <Combobox
        label={label}
        options={options}
        value={value ?? UNASSIGNED}
        onChange={(next) => {
          setError(null)
          onChange(next ? next : null)
        }}
        onCreate={(name) => void addPerson(name)}
        createLabel={(name) => `Add person “${name}”`}
        placeholder="Unassigned"
        emptyText="Type a name to add a person"
        error={error ?? undefined}
      />
      {people.me && value !== people.me.id && (
        <Button
          size="sm"
          variant="ghost"
          className="assignee-field__me"
          onClick={() => onChange(people.me!.id)}
        >
          Assign to me
        </Button>
      )}
    </div>
  )
}
