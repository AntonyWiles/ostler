/*
 * Writes the user guide's keyboard shortcuts page from the shortcut table
 * (src/renderer/navigation/shortcut-table.ts), so the page and the app cannot
 * drift: `npm run docs:shortcuts` writes it, and `npm run lint` runs this with
 * --check, which fails when the committed page is out of date.
 */
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const projectRoot = path.resolve(__dirname, '..')
const TABLE = path.join(projectRoot, 'src', 'renderer', 'navigation', 'shortcut-table.ts')
const PAGE = path.join(projectRoot, 'docs', 'user-guide', '16-keyboard-shortcuts.md')

/** Loads the table module: it has no imports, so transpiling it is enough. */
function loadTable(file = TABLE) {
  const source = fs.readFileSync(file, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  })
  const module = { exports: {} }
  new Function('module', 'exports', outputText)(module, module.exports)
  return module.exports
}

/** "G then H" → "<kbd>G</kbd> then <kbd>H</kbd>"; "Ctrl+K" → "<kbd>Ctrl</kbd>+<kbd>K</kbd>". */
function keysMarkdown(keys) {
  return keys
    .split(/ (then|or) /)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .split(/\+(?!$)/)
            .map((key) => `\`${key.replace(/\|/g, '\\|')}\``)
            .join(' + ')
    )
    .join(' ')
}

/** The page's markdown for a loaded table. */
function renderPage(table) {
  const lines = [
    '# Keyboard shortcuts',
    '',
    '<!-- Generated from src/renderer/navigation/shortcut-table.ts by `npm run docs:shortcuts`. Do not edit by hand. -->',
    '',
    'Press `?` anywhere to see this list in the app, with a search box. Single-key shortcuts work when',
    "you aren't typing in a field and no dialog is open.",
    ''
  ]
  for (const group of table.shortcutGroups()) {
    lines.push(`## ${group.label}`, '', '| Keys | What it does |', '| --- | --- |')
    for (const entry of group.shortcuts) {
      lines.push(`| ${keysMarkdown(entry.keys)} | ${entry.label.replace(/\|/g, '\\|')} |`)
    }
    lines.push('')
  }
  lines.push(
    'Tooltips in the app show the same keys. In menus, the keys for an item are shown on its right.',
    ''
  )
  return lines.join('\n')
}

function main(argv) {
  const check = argv.includes('--check')
  const expected = renderPage(loadTable())
  if (check) {
    const actual = fs.existsSync(PAGE) ? fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n') : ''
    if (actual !== expected) {
      process.stderr.write(
        `generate-shortcuts-doc: ${path.relative(projectRoot, PAGE)} is out of date with the shortcut table. Run \`npm run docs:shortcuts\`.\n`
      )
      return 1
    }
    return 0
  }
  fs.writeFileSync(PAGE, expected)
  process.stdout.write(`Wrote ${path.relative(projectRoot, PAGE)}\n`)
  return 0
}

if (require.main === module) process.exitCode = main(process.argv.slice(2))

module.exports = { loadTable, renderPage, keysMarkdown, PAGE }
