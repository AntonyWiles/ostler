const fs = require('fs')
const path = require('path')

const srcPath = path.join(__dirname, '..', 'electron', 'services', 'sandbox-service.ts')
const src = fs.readFileSync(srcPath, 'utf8')
const marker = 'const LAUNCH_SCRIPT = '
const start = src.indexOf(marker) + marker.length

// Scan for the matching closing backtick, respecting backslash escapes,
// so an escaped backtick (\`) inside the template literal doesn't end the
// scan early - a naive indexOf('`', start) would stop at the FIRST escaped
// backtick rather than the real closing one.
let i = start + 1 // skip opening backtick
let out = ''
while (src[i] !== '`') {
  if (src[i] === '\\') {
    out += src[i] + src[i + 1]
    i += 2
  } else {
    out += src[i]
    i += 1
  }
}

const literalSource = '`' + out + '`'
// eslint-disable-next-line no-eval
const value = eval(literalSource)

const outPath = path.join(__dirname, 'verify-launch-script.ps1')
fs.writeFileSync(outPath, value, 'utf8')
console.log(`Wrote ${value.length} chars to ${outPath}`)
console.log(
  'Line with StringBuilder:',
  value.split('\n').find((l) => l.includes('StringBuilder'))
)
