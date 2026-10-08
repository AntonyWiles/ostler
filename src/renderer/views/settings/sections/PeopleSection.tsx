import { useState } from 'react'
import type { Person } from '@shared/nexus-api'
import { PROJECT_COLORS } from '@shared/project-colors'
import { usePeople } from '../../../context/PeopleContext'
import { ProjectColorPicker } from '../../../components/ProjectColorPicker'
import { PersonAvatar } from '../../planning/AssigneeField'
import { Badge, Button, Checkbox, TextField, useToast } from '../../../ui'
import { SettingsGroup, useSettings } from '../settings-form'

/**
 * Settings › People (P5.1): who work can be assigned to, and which of them is
 * you. People are records, not accounts (D5), shared by every project.
 * Archiving is reversible, so it happens at once and offers undo; an
 * archived person keeps their tasks but is no longer offered in pickers.
 */
export function PeopleSection() {
  const { markSaved, setError } = useSettings()
  const people = usePeople()
  const { toastUndo } = useToast()
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const listed = showArchived ? people.all : people.active
  const archivedCount = people.all.length - people.active.length

  const changed = async (result: { ok: true } | { ok: false; error: string }) => {
    if (!result.ok) {
      setError(result.error)
      return false
    }
    setError(null)
    await people.refresh()
    markSaved()
    return true
  }

  const add = async () => {
    const name = newName.trim()
    if (!name) return
    if (await changed(await window.nexusAPI.createPerson({ name }))) setNewName('')
  }

  const archive = async (person: Person) => {
    if (!(await changed(await window.nexusAPI.archivePerson(person.id)))) return
    toastUndo(`Archived ${person.name}`, async () => {
      await changed(await window.nexusAPI.unarchivePerson(person.id))
    })
  }

  return (
    <>
      <SettingsGroup
        title="People you assign work to"
        description="The people you assign tasks to. They are names in Nexus, not accounts, and every project shares them."
      >
        <ul className="nexus-settings-people" aria-label="People">
          {listed.map((person) =>
            editing === person.id ? (
              <li key={person.id} className="nexus-settings-person is-editing">
                <PersonEditor
                  person={person}
                  onCancel={() => setEditing(null)}
                  onSave={async (updates) => {
                    if (await changed(await window.nexusAPI.updatePerson(person.id, updates)))
                      setEditing(null)
                  }}
                />
              </li>
            ) : (
              <li key={person.id} className="nexus-settings-person">
                <PersonAvatar person={person} size="md" />
                <span className="nexus-settings-person-name">
                  {person.name}
                  {person.isMe && <Badge tone="info">You</Badge>}
                  {person.archivedAt !== null && <Badge>Archived</Badge>}
                </span>
                <div className="nexus-settings-person-actions">
                  {!person.isMe && person.archivedAt === null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${person.name} is me`}
                      onClick={() => void window.nexusAPI.setMe(person.id).then(changed)}
                    >
                      This is me
                    </Button>
                  )}
                  <Button
                    size="sm"
                    aria-label={`Edit ${person.name}`}
                    onClick={() => setEditing(person.id)}
                  >
                    Edit…
                  </Button>
                  {person.archivedAt === null ? (
                    <Button
                      size="sm"
                      disabled={person.isMe}
                      title={person.isMe ? 'Choose someone else as you first' : undefined}
                      aria-label={`Archive ${person.name}`}
                      onClick={() => void archive(person)}
                    >
                      Archive
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      aria-label={`Restore ${person.name}`}
                      onClick={() => void window.nexusAPI.unarchivePerson(person.id).then(changed)}
                    >
                      Restore
                    </Button>
                  )}
                </div>
              </li>
            )
          )}
        </ul>
        {archivedCount > 0 && (
          <Checkbox
            label={`Show archived people (${archivedCount})`}
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
          />
        )}
        <form
          className="nexus-settings-person-add"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <TextField
            label="Add a person"
            placeholder="Name"
            maxLength={80}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!newName.trim()}>
            Add person
          </Button>
        </form>
      </SettingsGroup>
    </>
  )
}

function PersonEditor({
  person,
  onCancel,
  onSave
}: {
  person: Person
  onCancel: () => void
  onSave: (updates: { name: string; initials: string; color: string }) => Promise<void>
}) {
  const [name, setName] = useState(person.name)
  const [initials, setInitials] = useState(person.initials)
  const [color, setColor] = useState(person.color)
  return (
    <form
      className="nexus-settings-person-editor"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) void onSave({ name: name.trim(), initials: initials.trim(), color })
      }}
    >
      <div className="nexus-settings-person-fields">
        <TextField
          label="Name"
          value={name}
          maxLength={80}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Initials"
          value={initials}
          maxLength={3}
          hint="Leave empty to use the name's."
          onChange={(event) => setInitials(event.target.value)}
        />
      </div>
      <ProjectColorPicker
        colors={[...PROJECT_COLORS]}
        value={color}
        onChange={setColor}
        name={`person-colour-${person.id}`}
      />
      <div className="nexus-settings-person-actions">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </div>
    </form>
  )
}
