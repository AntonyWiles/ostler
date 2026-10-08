/*
 * Fails when package.json's `build.productName`, `build.appId` or the deep-link
 * scheme the installer registers (`build.protocols`) differ from
 * src/shared/brand.ts, the single source of product identity. package.json
 * cannot import TypeScript, so `npm run lint` runs this instead.
 */
const fs = require('node:fs')
const path = require('node:path')

/** Reads one `key: 'value'` string from brand.ts's literal BRAND object. */
function brandValue(brandSource, key) {
  const match = new RegExp(`\\b${key}:\\s*'([^']*)'`).exec(brandSource)
  if (!match) throw new Error(`brand.ts has no ${key}`)
  return match[1]
}

/** Returns one message per mismatch; empty when package.json agrees with brand.ts. */
function checkBrand(packageJson, brandSource) {
  const build = packageJson.build || {}
  const expected = [
    ['build.productName', build.productName, brandValue(brandSource, 'fullName')],
    ['build.appId', build.appId, brandValue(brandSource, 'appUserModelId')],
    [
      'build.protocols[0].schemes[0]',
      build.protocols?.[0]?.schemes?.[0],
      brandValue(brandSource, 'urlScheme')
    ]
  ]
  return expected
    .filter(([, actual, wanted]) => actual !== wanted)
    .map(
      ([field, actual, wanted]) =>
        `package.json ${field} is ${JSON.stringify(actual)}, brand.ts says ${JSON.stringify(wanted)}`
    )
}

function main(projectRoot) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  const brandSource = fs.readFileSync(path.join(projectRoot, 'src', 'shared', 'brand.ts'), 'utf8')
  const problems = checkBrand(packageJson, brandSource)
  for (const problem of problems) process.stderr.write(`check-brand: ${problem}\n`)
  return problems.length === 0 ? 0 : 1
}

if (require.main === module) {
  process.exitCode = main(
    process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..')
  )
}

module.exports = { checkBrand, brandValue }
