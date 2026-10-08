import changelogText from '../../../CHANGELOG.md?raw'

/**
 * The user guide and the changelog, bundled into the app (P8.1). The pages
 * are the markdown files in `docs/user-guide/`, the same files the
 * repository shows, so there is one source for both. A file's name gives its
 * order and its path in the app: `03-tasks.md` is the third page, at
 * `/help/tasks`. Its first `# ` heading is its title.
 */
const PAGE_FILES = import.meta.glob('../../../docs/user-guide/*.md', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

/** Screenshots the pages show, by their path relative to the guide (`images/home.png`). */
const IMAGE_FILES = import.meta.glob('../../../docs/user-guide/images/*.png', {
  query: '?url',
  import: 'default',
  eager: true
}) as Record<string, string>

export interface GuidePage {
  /** Its path in the app: `/help/:slug`. */
  slug: string
  title: string
  /** The markdown, without its title heading (the viewer shows the title itself). */
  body: string
}

/** `docs/user-guide/03-tasks.md` → order 3, slug `tasks`; null for a file without an order. */
export function parseGuideFileName(path: string): { order: number; slug: string } | null {
  const match = /(?:^|\/)(\d+)-([a-z0-9-]+)\.md$/.exec(path)
  return match ? { order: Number(match[1]), slug: match[2] } : null
}

/** Splits the first `# ` heading off a page. */
export function splitTitle(markdown: string, fallback: string): { title: string; body: string } {
  const match = /^\s*#\s+(.+?)\s*(?:\r?\n|$)/.exec(markdown)
  if (!match) return { title: fallback, body: markdown }
  return { title: match[1], body: markdown.slice(match[0].length).replace(/^\s+/, '') }
}

/** The pages from a set of files, in order. */
export function buildGuide(files: Record<string, string>): GuidePage[] {
  return Object.entries(files)
    .map(([path, text]) => ({ name: parseGuideFileName(path), text }))
    .filter((entry): entry is { name: { order: number; slug: string }; text: string } =>
      Boolean(entry.name)
    )
    .sort((a, b) => a.name.order - b.name.order)
    .map(({ name, text }) => ({ slug: name.slug, ...splitTitle(text, name.slug) }))
}

export const GUIDE_PAGES: GuidePage[] = buildGuide(PAGE_FILES)

export function findGuidePage(slug: string | undefined): GuidePage | undefined {
  return GUIDE_PAGES.find((page) => page.slug === slug)
}

/** Where a link in a page goes: another page, a bundled image, or the web. */
export function resolveGuideLink(
  href: string
): { kind: 'page'; slug: string; hash: string } | { kind: 'external'; url: string } | null {
  if (/^https?:\/\//i.test(href)) return { kind: 'external', url: href }
  const page = /^(?:\.\/)?(?:\d+-)?([a-z0-9-]+)\.md(#[\w-]*)?$/.exec(href)
  if (page) return { kind: 'page', slug: page[1], hash: page[2] ?? '' }
  if (href.startsWith('#')) return { kind: 'page', slug: '', hash: href }
  return null
}

/** The bundled URL of an image a page names (`images/home.png`), or null. */
export function guideImageUrl(src: string): string | null {
  const name = src.replace(/^\.\//, '')
  const entry = Object.entries(IMAGE_FILES).find(([path]) => path.endsWith(`/${name}`))
  return entry ? entry[1] : null
}

/**
 * What's new for `version`: its section of CHANGELOG.md (Keep a Changelog
 * form), or the Unreleased section while the version has none. Null when
 * neither has anything in it.
 */
export function changelogSection(
  changelog: string,
  version: string
): { heading: string; body: string } | null {
  const sections = [
    ...changelog.matchAll(/^## \[([^\]]+)\][^\n]*\n([\s\S]*?)(?=^## \[|(?![\s\S]))/gm)
  ]
  const find = (name: string) =>
    sections.find((section) => section[1].toLowerCase() === name.toLowerCase())
  const section = find(version) ?? find('Unreleased')
  if (!section) return null
  const body = section[2].replace(/^\[[^\]]+\]:.*$/gm, '').trim()
  if (!body) return null
  return { heading: `Version ${version}`, body }
}

export function whatsNew(version: string): { heading: string; body: string } | null {
  return changelogSection(changelogText, version)
}
