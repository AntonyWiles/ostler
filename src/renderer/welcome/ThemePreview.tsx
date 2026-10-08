import type { ThemeSetting } from '@shared/nexus-api'

/**
 * A small picture of the app in a theme: a sidebar, a header and three
 * cards, drawn with that theme's own tokens (`data-theme` on the picture), so
 * the welcome can show Light and Dark side by side. System shows both halves.
 */
export function ThemePreview({ theme }: { theme: ThemeSetting }) {
  if (theme === 'system') {
    return (
      <span className="nexus-theme-preview nexus-theme-preview--split" aria-hidden="true">
        <Picture theme="light" />
        <Picture theme="dark" />
      </span>
    )
  }
  return (
    <span className="nexus-theme-preview" aria-hidden="true">
      <Picture theme={theme} />
    </span>
  )
}

function Picture({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <span className="nexus-theme-preview__picture" data-theme={theme}>
      <span className="nexus-theme-preview__sidebar" />
      <span className="nexus-theme-preview__main">
        <span className="nexus-theme-preview__bar" />
        <span className="nexus-theme-preview__cards">
          <span className="nexus-theme-preview__card is-accent" />
          <span className="nexus-theme-preview__card" />
          <span className="nexus-theme-preview__card" />
        </span>
      </span>
    </span>
  )
}
