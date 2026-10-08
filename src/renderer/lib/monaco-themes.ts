/**
 * Monaco's light and dark themes, generated from tokens.css so the editor
 * matches the rest of the app. Monaco cannot read CSS variables, so the
 * values are read once from a probe element per theme and handed over as
 * colours. Define them in the editor's `beforeMount`, before it renders,
 * or it flashes Monaco's own theme first.
 */

export type NexusMonacoTheme = 'nexus-light' | 'nexus-dark'

export const MONACO_THEME_NAME: Record<'light' | 'dark', NexusMonacoTheme> = {
  light: 'nexus-light',
  dark: 'nexus-dark'
}

/** Which Monaco colour each token paints. */
const COLOR_TOKENS: Record<string, string> = {
  'editor.background': '--color-surface',
  'editor.foreground': '--color-text',
  'editorLineNumber.foreground': '--color-text-muted',
  'editorLineNumber.activeForeground': '--color-text',
  'editorCursor.foreground': '--color-accent',
  'editor.selectionBackground': '--color-surface-selected',
  'editor.inactiveSelectionBackground': '--color-surface-active',
  'editor.lineHighlightBackground': '--color-surface-hover',
  'editorIndentGuide.background': '--color-border',
  'editorWhitespace.foreground': '--color-border-strong',
  'editorWidget.background': '--color-surface-raised',
  'editorWidget.border': '--color-border',
  'editorGutter.background': '--color-surface',
  'minimap.background': '--color-surface-sunken',
  'scrollbarSlider.background': '--color-surface-active',
  'scrollbarSlider.hoverBackground': '--color-border-strong',
  focusBorder: '--color-focus',
  'diffEditor.insertedTextBackground': '--color-success-subtle',
  'diffEditor.removedTextBackground': '--color-danger-subtle',
  'diffEditor.insertedLineBackground': '--color-success-subtle',
  'diffEditor.removedLineBackground': '--color-danger-subtle'
}

export interface MonacoThemeData {
  base: 'vs' | 'vs-dark'
  inherit: boolean
  rules: []
  colors: Record<string, string>
}

const HEX = /^#[0-9a-f]{3,8}$/i

/**
 * The theme for one appearance. `read` returns a token's value; anything
 * Monaco cannot take (not a hex colour, as under Windows high contrast) is
 * left to Monaco's base theme.
 */
export function monacoThemeFromTokens(
  theme: 'light' | 'dark',
  read: (token: string) => string
): MonacoThemeData {
  const colors: Record<string, string> = {}
  for (const [key, token] of Object.entries(COLOR_TOKENS)) {
    const value = read(token).trim()
    if (HEX.test(value)) colors[key] = value
  }
  return { base: theme === 'dark' ? 'vs-dark' : 'vs', inherit: true, rules: [], colors }
}

/** Reads one theme's tokens from a hidden element carrying its data-theme. */
function readTokens(theme: 'light' | 'dark'): (token: string) => string {
  const probe = document.createElement('div')
  probe.dataset.theme = theme
  probe.hidden = true
  document.body.append(probe)
  const style = getComputedStyle(probe)
  const values = new Map<string, string>()
  for (const token of Object.values(COLOR_TOKENS)) {
    values.set(token, style.getPropertyValue(token))
  }
  probe.remove()
  return (token) => values.get(token) ?? ''
}

interface MonacoLike {
  editor: { defineTheme: (name: string, data: MonacoThemeData) => void }
}

/** Defines both Nexus themes on a Monaco instance. Safe to call more than once. */
export function defineNexusMonacoThemes(monaco: MonacoLike): void {
  for (const theme of ['light', 'dark'] as const) {
    monaco.editor.defineTheme(
      MONACO_THEME_NAME[theme],
      monacoThemeFromTokens(theme, readTokens(theme))
    )
  }
}
