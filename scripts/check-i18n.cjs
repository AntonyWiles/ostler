/*
 * Keeps the interface translatable (P11.1, docs/translating.md). `npm run lint`
 * runs it and fails when:
 *   - code uses a key that English (src/shared/locales/en/) does not have;
 *   - src/renderer has a raw JSX text node, or a literal string in a prop
 *     people read (`title`, `aria-label`, `placeholder` and the like), outside
 *     the allowlist below: those strings belong in the English resources;
 *   - another language has a key English does not, or drops a `{{value}}`
 *     its English has (a translation that would show the wrong thing).
 * It warns, without failing, about English keys nothing uses.
 *
 * Keys are found as `t('ns:key')`, `t("ns:key")`, `i18nKey="ns:key"` and
 * nested `$t(ns:key)` in the strings themselves. A key built at run time,
 * t(`navigation:shortcuts.${id}`), counts every key under its static prefix
 * as used, and the prefix must exist.
 */
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const projectRoot = path.resolve(__dirname, '..')
const LOCALES = path.join(projectRoot, 'src', 'shared', 'locales')
const SOURCE_LANGUAGE = 'en'
const DEFAULT_NAMESPACE = 'common'
const CODE_ROOTS = ['src', 'electron']

/**
 * Files in src/renderer that may hold raw text, by path relative to
 * src/renderer (forward slashes), each with the reason.
 */
const ALLOWLIST = {
  'views/dev/UiGallery.tsx': 'the component gallery, a development-only page (/dev/ui)'
}

/** Props whose string value people read or hear. */
const TEXT_PROPS = new Set([
  'title',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'alt',
  'label',
  'hint',
  'description',
  'legend',
  'heading',
  'subtitle',
  'emptyText',
  'confirmLabel',
  'cancelLabel',
  'actionLabel',
  'valueText',
  'tooltip',
  'content',
  'unit'
])

/** Props named for text: `submitLabel`, `disabledReason`, `emptyTitle`. */
const TEXT_PROP_SUFFIX =
  /[a-z](Label|Title|Text|Hint|Description|Reason|Message|Placeholder|Heading|Header|Caption|Tooltip|Legend)$/

/**
 * Whether a string is something to translate: it has a letter in it, and it
 * is not technical text that reads the same in every language, such as a
 * path, a URL or a branch prefix ("origin/", "http://127.0.0.1:").
 */
function hasWords(text) {
  const trimmed = text.trim()
  if (/^[\w./:@#?=&%+-]+$/.test(trimmed) && /[/:@]/.test(trimmed)) return false
  return /\p{L}/u.test(text)
}

/** The text a JSX text node renders, with JSX's whitespace rules. */
function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/)
  let lastNonEmpty = 0
  lines.forEach((line, index) => {
    if (/[^ \t]/.test(line)) lastNonEmpty = index
  })
  let out = ''
  lines.forEach((line, index) => {
    let text = line.replace(/\t/g, ' ')
    if (index !== 0) text = text.replace(/^[ ]+/, '')
    if (index !== lines.length - 1) text = text.replace(/[ ]+$/, '')
    if (text) out += index !== lastNonEmpty ? `${text} ` : text
  })
  return out
}

function scriptKind(file) {
  return file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
}

/**
 * Raw text in one renderer file: JSX text nodes and literal strings in text
 * props. Returns `{ line, message }` problems.
 */
function checkRendererSource(source, file = 'file.tsx') {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file))
  const problems = []
  const report = (node, message) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    problems.push({ line: line + 1, message })
  }
  const literalText = (node) => {
    if (!node) return null
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
    if (ts.isJsxExpression(node)) return literalText(node.expression)
    if (ts.isTemplateExpression(node)) {
      return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' ')
    }
    if (ts.isConditionalExpression(node)) {
      return [literalText(node.whenTrue), literalText(node.whenFalse)].filter(Boolean).join(' ')
    }
    if (ts.isParenthesizedExpression(node)) return literalText(node.expression)
    return null
  }
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const text = jsxText(node.text)
      if (hasWords(text)) report(node, `raw JSX text "${text.slice(0, 60)}"`)
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf)
      const text = literalText(node.initializer)
      if ((TEXT_PROPS.has(name) || TEXT_PROP_SUFFIX.test(name)) && text && hasWords(text)) {
        report(node, `literal ${name}="${text.slice(0, 60)}"`)
      }
    } else if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      const text = literalText(node.expression)
      if (text && hasWords(text)) report(node, `raw JSX string "${text.slice(0, 60)}"`)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return problems
}

/** Keys a source file uses: exact keys and run-time prefixes, each `ns:key`. */
function keysInSource(source, file = 'file.tsx') {
  const exact = new Set()
  const prefixes = new Set()
  const qualify = (key) => (key.includes(':') ? key : `${DEFAULT_NAMESPACE}:${key}`)
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file))
  const add = (node) => {
    if (!node) return
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      exact.add(qualify(node.text))
    } else if (ts.isTemplateExpression(node)) {
      prefixes.add(qualify(node.head.text.replace(/\.$/, '')))
    } else if (ts.isConditionalExpression(node)) {
      add(node.whenTrue)
      add(node.whenFalse)
    } else if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
      add(node.expression)
    }
  }
  const visit = (node) => {
    // Any literal that names a key ('tasks:drawer.title') counts, wherever it
    // is: a key may be kept in data and translated where it is shown.
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (KEY_LITERAL.test(node.text)) exact.add(node.text)
    } else if (ts.isTemplateExpression(node) && KEY_PREFIX.test(node.head.text)) {
      prefixes.add(node.head.text.replace(/\.$/, ''))
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee) &&
            ts.isIdentifier(callee.expression) &&
            callee.expression.text === 'i18n'
          ? `i18n.${callee.name.text}`
          : null
      if (name === 't' || name === 'i18n.t' || name === 'msg') add(node.arguments[0])
    } else if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'i18nKey') {
      add(node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { exact, prefixes }
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'locales') walk(full, out)
    } else if (/\.(ts|tsx|cts|cjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

/** A namespace tree flattened to `key → text`. */
function flatten(tree, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.set(full, value)
    else if (value && typeof value === 'object') flatten(value, full, out)
  }
  return out
}

const NAMESPACES = fs.existsSync(path.join(LOCALES, SOURCE_LANGUAGE))
  ? fs
      .readdirSync(path.join(LOCALES, SOURCE_LANGUAGE))
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
  : []
const KEY_LITERAL = new RegExp(`^(${NAMESPACES.join('|')}):[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+$`)
const KEY_PREFIX = new RegExp(`^(${NAMESPACES.join('|')}):([A-Za-z0-9_]+\\.)+$`)

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/

/** Every language's strings: language → `ns:key` → text. */
function loadLocales(root = LOCALES) {
  const languages = new Map()
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const strings = new Map()
    for (const file of fs.readdirSync(path.join(root, entry.name))) {
      if (!file.endsWith('.json')) continue
      const namespace = file.slice(0, -'.json'.length)
      const tree = JSON.parse(fs.readFileSync(path.join(root, entry.name, file), 'utf8'))
      for (const [key, text] of flatten(tree)) strings.set(`${namespace}:${key}`, text)
    }
    languages.set(entry.name, strings)
  }
  return languages
}

/** Whether English has `key`, directly or as plural forms. */
function hasKey(english, key) {
  if (english.has(key)) return true
  // Plural forms (`key_one`) and contexts (`key_hours`, `key_hours_one`).
  return [...english.keys()].some(
    (candidate) => candidate.startsWith(`${key}_`) && !candidate.endsWith('_comment')
  )
}

function placeholders(text) {
  return new Set([...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((match) => match[1]))
}

function check({ root = projectRoot, locales = LOCALES } = {}) {
  const errors = []
  const warnings = []
  const languages = loadLocales(locales)
  const english = languages.get(SOURCE_LANGUAGE) ?? new Map()

  const used = new Set()
  const prefixes = new Set()
  for (const codeRoot of CODE_ROOTS) {
    for (const file of walk(path.join(root, codeRoot))) {
      const source = fs.readFileSync(file, 'utf8')
      const relative = path.relative(root, file).replace(/\\/g, '/')
      const keys = keysInSource(source, file)
      for (const key of keys.exact) {
        used.add(key)
        if (!hasKey(english, key)) errors.push(`${relative}: unknown key ${key}`)
      }
      for (const prefix of keys.prefixes) {
        prefixes.add(prefix)
        const some = [...english.keys()].some((key) => key.startsWith(`${prefix}.`))
        if (!some) errors.push(`${relative}: no keys under ${prefix}`)
      }
      if (relative.startsWith('src/renderer/') && /\.tsx?$/.test(relative)) {
        const inRenderer = relative.slice('src/renderer/'.length)
        if (ALLOWLIST[inRenderer]) continue
        for (const problem of checkRendererSource(source, file)) {
          errors.push(`${relative}:${problem.line}: ${problem.message}`)
        }
      }
    }
  }

  // Nested keys: "$t(common:count.task, { … })" inside a string uses that key.
  for (const text of english.values()) {
    for (const match of text.matchAll(/\$t\(([^,)]+)/g)) {
      const key = match[1].trim()
      used.add(key.includes(':') ? key : `${DEFAULT_NAMESPACE}:${key}`)
    }
  }

  // The product's names come from brand.ts through {{brand}}, {{brandFull}}
  // and {{aiName}}, never typed into a string (D3: the name may change).
  const brandFile = path.join(root, 'src', 'shared', 'brand.ts')
  if (fs.existsSync(brandFile)) {
    const brand = fs.readFileSync(brandFile, 'utf8')
    const names = ['fullName', 'aiName', 'name']
      .map((name) => new RegExp(`\\b${name}:\\s*'([^']*)'`).exec(brand)?.[1])
      .filter(Boolean)
    for (const [key, text] of english) {
      const named = names.find((name) => new RegExp(`\\b${name}\\b`).test(text))
      if (named)
        errors.push(`en: ${key} names "${named}"; use {{brand}}, {{brandFull}} or {{aiName}}`)
    }
  }

  for (const key of english.keys()) {
    if (key.endsWith('_comment')) {
      const target = key.slice(0, -'_comment'.length)
      if (!hasKey(english, target)) errors.push(`en: ${key} comments on a key that does not exist`)
      continue
    }
    const base = key.replace(PLURAL_SUFFIX, '')
    const isUsed =
      used.has(key) ||
      used.has(base) ||
      [...used].some((usedKey) => key.startsWith(`${usedKey}_`)) ||
      [...prefixes].some((prefix) => key.startsWith(`${prefix}.`))
    if (!isUsed) warnings.push(`en: unused key ${key}`)
  }

  for (const [language, strings] of languages) {
    if (language === SOURCE_LANGUAGE) continue
    for (const [key, text] of strings) {
      if (key.endsWith('_comment')) continue
      const base = key.replace(PLURAL_SUFFIX, '')
      const source = english.get(key) ?? english.get(`${base}_other`) ?? english.get(base)
      if (source === undefined) {
        errors.push(`${language}: ${key} is not in English`)
        continue
      }
      const missing = [...placeholders(source)].filter(
        (name) => name !== 'count' && !placeholders(text).has(name)
      )
      if (missing.length > 0) {
        errors.push(`${language}: ${key} leaves out {{${missing.join('}}, {{')}}}`)
      }
    }
  }
  return { errors, warnings }
}

function main(argv) {
  const { errors, warnings } = check()
  const verbose = argv.includes('--warnings')
  if (warnings.length > 0) {
    if (verbose) for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`)
    else
      process.stderr.write(
        `check-i18n: ${warnings.length} unused English key(s); run with --warnings to list them.\n`
      )
  }
  if (errors.length > 0) {
    for (const error of errors) process.stderr.write(`${error}\n`)
    process.stderr.write(
      `\ncheck-i18n: ${errors.length} problem(s). Move user-facing text into src/shared/locales/en/ (docs/translating.md).\n`
    )
    return 1
  }
  return 0
}

module.exports = { checkRendererSource, keysInSource, check, jsxText, ALLOWLIST, TEXT_PROPS }

if (require.main === module) process.exitCode = main(process.argv.slice(2))
