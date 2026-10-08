import fs from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { SHORTCUTS, shortcutGroups } from '../../src/renderer/navigation/shortcut-table'

const require = createRequire(import.meta.url)
const generator = require('../../scripts/generate-shortcuts-doc.cjs') as {
  loadTable(): { shortcutGroups: typeof shortcutGroups }
  renderPage(table: { shortcutGroups: typeof shortcutGroups }): string
  PAGE: string
}

describe('the generated keyboard shortcuts page (P8.1)', () => {
  const committed = () => fs.readFileSync(generator.PAGE, 'utf8').replace(/\r\n/g, '\n')

  it('matches the shortcut table', () => {
    expect(committed()).toBe(generator.renderPage(generator.loadTable()))
  })

  it('lists every shortcut that works today, and none that does not', () => {
    const page = committed()
    for (const entry of SHORTCUTS) {
      const listed = page.includes(`| ${entry.label} |`)
      expect(listed, entry.id).toBe(!('since' in entry))
    }
  })

  it('stops matching when the table changes', () => {
    const changed = {
      shortcutGroups: () =>
        shortcutGroups().map((group) => ({
          ...group,
          shortcuts: group.shortcuts.map((entry) =>
            entry.id === 'palette' ? { ...entry, keys: 'Ctrl+P' } : entry
          )
        }))
    }
    expect(generator.renderPage(changed)).not.toBe(committed())
  })
})
