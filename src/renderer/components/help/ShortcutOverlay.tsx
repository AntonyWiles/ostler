import { useMemo, useState } from 'react'
import { shortcutGroups, type ShortcutDefinition } from '../../navigation/shortcuts'
import { Dialog, Kbd, SearchField } from '../../ui'
import './ShortcutOverlay.css'

/**
 * The `?` overlay (P8.1): every shortcut in the shortcut table, grouped by
 * where it works, with a search box. It reads `shortcuts.ts` and nothing
 * else, so it cannot disagree with the handlers or the tooltips.
 */
export function ShortcutOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (entry: ShortcutDefinition) => {
      const text = `${entry.label} ${entry.keys}`.toLowerCase()
      return words.every((word) => text.includes(word))
    }
    return shortcutGroups()
      .map((group) => ({ ...group, shortcuts: group.shortcuts.filter(matches) }))
      .filter((group) => group.shortcuts.length > 0)
  }, [query])

  return (
    <Dialog
      open={open}
      onClose={() => {
        setQuery('')
        onClose()
      }}
      title="Keyboard shortcuts"
      description="Single-key shortcuts work when you aren't typing in a field."
      size="lg"
      className="nexus-shortcut-overlay"
    >
      <SearchField
        label="Search shortcuts"
        placeholder="Search shortcuts"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        data-autofocus
      />
      {groups.length === 0 ? (
        <p className="nexus-shortcut-overlay__empty" role="status">
          No shortcut matches “{query.trim()}”.
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.id} className="nexus-shortcut-overlay__group">
            <h3>{group.label}</h3>
            <dl>
              {group.shortcuts.map((entry) => (
                <div key={entry.id} className="nexus-shortcut-overlay__row">
                  <dt>{entry.label}</dt>
                  <dd>
                    <ShortcutKeys keys={entry.keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))
      )}
    </Dialog>
  )
}

/** Keys as keycaps: "G then H" and "Alt+Shift+Left or Right" read as words between the caps. */
export function ShortcutKeys({ keys }: { keys: string }) {
  const parts = keys.split(/ (then|or) /)
  return (
    <span className="nexus-shortcut-keys">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="nexus-shortcut-keys__word">
            {part}
          </span>
        ) : (
          <Kbd key={index} shortcut={part} />
        )
      )}
    </span>
  )
}
