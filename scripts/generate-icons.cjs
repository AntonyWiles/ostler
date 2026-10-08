/*
 * Renders the app's icons from build/icons/mark.svg, their single source
 * (P8.2): PNGs from 16 to 1024 px, a multi-size icon.ico for the window, the
 * installer and the tray, and the taskbar's Inbox badges (1 to 9, then 9+).
 * `npm run icons` writes them; the outputs are committed, so a build never
 * needs these dev-only tools (@resvg/resvg-js, png-to-ico).
 */
const fs = require('node:fs')
const path = require('node:path')

const projectRoot = path.resolve(__dirname, '..')
const ICONS = path.join(projectRoot, 'build', 'icons')
const MARK = path.join(ICONS, 'mark.svg')

const PNG_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024]
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

/** The badge labels the taskbar overlay can show (`badgeText` in src/shared/taskbar.ts). */
const BADGES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '9+']

/** The file a badge label is stored in: "9+" is badge-9plus.png. */
function badgeFile(label) {
  return `badge-${label.replace('+', 'plus')}.png`
}

/** A 32 px overlay badge: a red disc with the count, readable at 16 px. */
function badgeSvg(label) {
  const size = label.length > 1 ? 13 : 18
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <circle cx="16" cy="16" r="15" fill="#c81e1e" stroke="#ffffff" stroke-width="2"/>
  <text x="16" y="16" dy="0.35em" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#ffffff">${label}</text>
</svg>`
}

function render(svg, width) {
  const { Resvg } = require('@resvg/resvg-js')
  return new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'Segoe UI' }
  })
    .render()
    .asPng()
}

async function main() {
  const pngToIco = require('png-to-ico')
  const mark = fs.readFileSync(MARK, 'utf8')
  const written = []
  const pngs = new Map()
  for (const size of PNG_SIZES) {
    const png = render(mark, size)
    pngs.set(size, png)
    const file = path.join(ICONS, `${size}x${size}.png`)
    fs.writeFileSync(file, png)
    written.push(file)
  }
  // electron-builder reads build/icons/icon.png (and icon.ico on Windows).
  fs.writeFileSync(path.join(ICONS, 'icon.png'), pngs.get(1024))
  written.push(path.join(ICONS, 'icon.png'))
  const ico = await (pngToIco.default ?? pngToIco)(ICO_SIZES.map((size) => pngs.get(size)))
  fs.writeFileSync(path.join(ICONS, 'icon.ico'), ico)
  written.push(path.join(ICONS, 'icon.ico'))
  for (const label of BADGES) {
    const file = path.join(ICONS, badgeFile(label))
    fs.writeFileSync(file, render(badgeSvg(label), 32))
    written.push(file)
  }
  for (const file of written) process.stdout.write(`Wrote ${path.relative(projectRoot, file)}\n`)
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`generate-icons: ${error.stack || error}\n`)
    process.exitCode = 1
  })
}

module.exports = { BADGES, badgeFile, PNG_SIZES, ICO_SIZES }
