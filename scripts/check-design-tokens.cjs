/*
 * Keeps raw colours and pixel type sizes out of the renderer (design-system.md,
 * "Tokens"). Colours, type sizes and the rest come only from tokens.css, so
 * `npm run lint` fails on:
 *   - hex, rgb()/rgba() and hsl()/hsla() colours, and pixel font-size, in any
 *     .css under src/renderer other than tokens.css;
 *   - literal colours in inline `style={{ ... }}` objects in .tsx files.
 * Dynamic values (a project's colour from data) are expressions, not literals,
 * so they pass.
 */
const fs = require('node:fs')
const path = require('node:path')

/**
 * Real exceptions, by path relative to src/renderer (forward slashes). Keep it
 * short and say why each one is here.
 */
const ALLOWLIST = {
  // The token source itself: the only place raw values are defined.
  'styles/tokens.css': 'defines the tokens'
}

const CSS_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/
const CSS_PX_FONT = /font-size\s*:\s*[-\d.]+px\b/
const STYLE_COLOUR_LITERAL =
  /(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\()|\b(?:color|background|backgroundColor|borderColor|fill|stroke|outlineColor)\s*:\s*['"`](?!var\(|transparent|inherit|currentColor|none)/

function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
}

/** Problems in one stylesheet, as `line: message`. */
function checkCss(source) {
  const problems = []
  const lines = stripCssComments(source).split('\n')
  lines.forEach((line, index) => {
    // Only declaration values: a selector such as `#root` is not a colour.
    const colon = line.indexOf(':')
    if (colon === -1 || /\{\s*$/.test(line)) return
    const value = line.slice(colon + 1)
    if (CSS_COLOUR.test(value)) problems.push(`${index + 1}: raw colour (use a colour token)`)
    if (CSS_PX_FONT.test(line)) problems.push(`${index + 1}: pixel font-size (use a type token)`)
  })
  return problems
}

/** The source text of every `style={{ ... }}` object, with its starting line. */
function inlineStyles(source) {
  const found = []
  const opener = /style=\{\{/g
  let match
  while ((match = opener.exec(source))) {
    let depth = 2
    let end = match.index + match[0].length
    while (end < source.length && depth > 0) {
      if (source[end] === '{') depth += 1
      else if (source[end] === '}') depth -= 1
      end += 1
    }
    const line = source.slice(0, match.index).split('\n').length
    found.push({ line, text: source.slice(match.index, end) })
  }
  return found
}

/** Problems in one component file, as `line: message`. */
function checkTsx(source) {
  return inlineStyles(source)
    .filter(({ text }) => STYLE_COLOUR_LITERAL.test(text))
    .map(({ line }) => `${line}: literal colour in an inline style (use a token or a class)`)
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

/** Every problem under a renderer folder, as `relative/path:line: message`. */
function checkTree(rendererRoot) {
  const problems = []
  for (const file of walk(rendererRoot)) {
    const relative = path.relative(rendererRoot, file).split(path.sep).join('/')
    if (ALLOWLIST[relative]) continue
    let found = []
    if (file.endsWith('.css')) found = checkCss(fs.readFileSync(file, 'utf8'))
    else if (file.endsWith('.tsx')) found = checkTsx(fs.readFileSync(file, 'utf8'))
    for (const problem of found) problems.push(`src/renderer/${relative}:${problem}`)
  }
  return problems
}

function main(projectRoot) {
  const problems = checkTree(path.join(projectRoot, 'src', 'renderer'))
  for (const problem of problems) process.stderr.write(`check-design-tokens: ${problem}\n`)
  return problems.length === 0 ? 0 : 1
}

if (require.main === module) {
  process.exitCode = main(
    process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..')
  )
}

module.exports = { checkCss, checkTsx, checkTree, ALLOWLIST }
