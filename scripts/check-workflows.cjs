/*
 * Fails when .github/workflows holds anything but the owner-approved
 * workflows. The owner does not want automation running on GitHub beyond the
 * release and the Windows CI run (AGENTS.md, "No new GitHub workflows"). Adding
 * a workflow means the owner changing ALLOWED here, by hand.
 */
const fs = require('node:fs')
const path = require('node:path')

const ALLOWED = ['release.yml', 'ci.yml']

const directory = path.join(__dirname, '..', '.github', 'workflows')
const found = fs.existsSync(directory) ? fs.readdirSync(directory) : []
const extra = found.filter((name) => !ALLOWED.includes(name))

if (extra.length > 0) {
  process.stderr.write(
    `GitHub workflows the owner has not approved: ${extra.join(', ')}\n` +
      'Nothing may run on GitHub except release.yml and ci.yml. Remove these files (AGENTS.md, "No new GitHub workflows").\n'
  )
  process.exitCode = 1
}
