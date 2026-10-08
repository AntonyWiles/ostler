/*
 * The whole quality gate in one command: `npm run verify`.
 *
 * Runs each check through its own npm script, so the scripts in package.json
 * stay the one definition of what a check is. Stops at the first failure.
 *
 * better-sqlite3 is a native module built for one ABI at a time: Electron's for
 * `npm run dev`, Node's for Vitest. The test scripts rebuild it for Node, so
 * this always rebuilds it for Electron at the end, even when a step failed,
 * and `npm run dev` works straight afterwards.
 */
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const projectRoot = path.resolve(__dirname, '..')
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npmExecPath = process.env.npm_execpath

const steps = ['typecheck', 'lint', 'format:check', 'test', 'test:components', 'test:integration']

function runScript(script) {
  process.stdout.write(`\n> verify: npm run ${script}\n`)
  // npm exposes its CLI path to scripts. Running that file with Node avoids
  // spawning npm.cmd through a shell on Windows.
  const [command, args, shell] = npmExecPath
    ? [process.execPath, [npmExecPath, 'run', script], false]
    : [npmCommand, ['run', script], process.platform === 'win32']
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: 'inherit', shell })
  if (result.error) process.stderr.write(`${result.error.stack || result.error}\n`)
  return result.status ?? 1
}

function main() {
  const startedAt = Date.now()
  let failed = null
  try {
    for (const step of steps) {
      if (runScript(step) !== 0) {
        failed = step
        break
      }
    }
  } finally {
    if (runScript('rebuild:native') !== 0) {
      process.stderr.write(
        '\nverify: could not rebuild better-sqlite3 for Electron; run `npm run rebuild:native` before `npm run dev`.\n'
      )
      failed = failed ?? 'rebuild:native'
    }
  }
  const seconds = Math.round((Date.now() - startedAt) / 1000)
  if (failed) {
    process.stderr.write(`\nverify: FAILED at \`npm run ${failed}\` (${seconds}s)\n`)
    process.exitCode = 1
  } else {
    process.stdout.write(`\nverify: all ${steps.length} checks passed (${seconds}s)\n`)
  }
}

main()
