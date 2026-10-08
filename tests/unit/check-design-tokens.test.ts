import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { checkCss, checkTsx, checkTree } from '../../scripts/check-design-tokens.cjs'

describe('check-design-tokens', () => {
  let dir: string | null = null

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  /** A throwaway src/renderer with the given files. */
  function renderer(files: Record<string, string>): string {
    dir = mkdtempSync(join(tmpdir(), 'nexus-tokens-'))
    for (const [name, content] of Object.entries(files)) {
      const path = join(dir, name)
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, content)
    }
    return dir
  }

  it('catches a hex colour in feature CSS', () => {
    const root = renderer({ 'views/Feature.css': '.feature {\n  color: #ff0000;\n}\n' })
    expect(checkTree(root)).toEqual([
      'src/renderer/views/Feature.css:2: raw colour (use a colour token)'
    ])
  })

  it('ignores tokens.css, where the raw values live', () => {
    const root = renderer({ 'styles/tokens.css': ':root {\n  --color-bg: #f6f7f9;\n}\n' })
    expect(checkTree(root)).toEqual([])
  })

  it('catches rgb(), hsl() and pixel font sizes, and passes tokens', () => {
    expect(checkCss('a {\n  background: rgb(0 0 0 / 50%);\n}')).toHaveLength(1)
    expect(checkCss('a {\n  color: hsla(0, 0%, 0%, 0.5);\n}')).toHaveLength(1)
    expect(checkCss('a {\n  font-size: 13px;\n}')).toEqual([
      '2: pixel font-size (use a type token)'
    ])
    expect(checkCss('a {\n  color: var(--color-text);\n  font-size: var(--text-body);\n}')).toEqual(
      []
    )
  })

  it('does not mistake an id selector or a comment for a colour', () => {
    expect(checkCss('#root {\n  display: flex;\n}\n/* was #ffffff */')).toEqual([])
  })

  it('catches a literal colour in an inline style, not a dynamic one', () => {
    expect(checkTsx("<span style={{ color: '#93c5fd' }} />")).toHaveLength(1)
    expect(checkTsx("<span style={{ background: 'red' }} />")).toHaveLength(1)
    expect(checkTsx('<span style={{ background: project.color }} />')).toEqual([])
    expect(checkTsx("<span style={{ color: 'var(--color-text)' }} />")).toEqual([])
  })

  it('passes on the repository', () => {
    expect(checkTree(join(__dirname, '..', '..', 'src', 'renderer'))).toEqual([])
  })
})
