import * as fs from 'fs'
import * as path from 'path'
import type { HarnessCommitRule } from '@shared/nexus-api'

/**
 * Installs a deliberately self-contained Git hook. Git runs hooks outside the
 * Electron process, so the validator cannot rely on TypeScript aliases or an
 * unpacked application directory. The hook reads its rules from Nexus user
 * data, which lets a project policy change take effect for live sessions too.
 */
export function writeCommitHook(
  hooksPath: string,
  validatorPath: string,
  rulesPath: string,
  electronExecutable: string
): void {
  fs.mkdirSync(hooksPath, { recursive: true })
  fs.writeFileSync(
    path.join(hooksPath, 'pre-commit'),
    `#!/bin/sh
# Managed by Nexus. This hook applies only to this isolated agent worktree.
if command -v node >/dev/null 2>&1; then
  node "${shellPath(validatorPath)}" "${shellPath(rulesPath)}"
else
  ELECTRON_RUN_AS_NODE=1 "${shellPath(electronExecutable)}" "${shellPath(validatorPath)}" "${shellPath(rulesPath)}"
fi
`,
    'utf8'
  )
  try {
    fs.chmodSync(path.join(hooksPath, 'pre-commit'), 0o755)
  } catch {
    // Git for Windows does not need a POSIX executable bit.
  }

  fs.writeFileSync(validatorPath, VALIDATOR_SOURCE, 'utf8')
}

export function writeCommitRules(rulesPath: string, rules: HarnessCommitRule[] | undefined): void {
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true })
  fs.writeFileSync(rulesPath, JSON.stringify(rules ?? [], null, 2), 'utf8')
}

function shellPath(value: string): string {
  // Forward slashes are accepted by Windows, Node, and Git's sh. Escape the
  // only character that would terminate a shell double-quoted argument.
  return value.replace(/\\/g, '/').replace(/"/g, '\\"')
}

const VALIDATOR_SOURCE = String.raw`'use strict'

const fs = require('fs')
const { spawnSync } = require('child_process')

const rulesPath = process.argv[2]
let rules
try {
  rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'))
} catch (error) {
  reject('policy-unavailable', 'Nexus could not load this workspace\'s commit policy. Contact the project owner and retry.')
}

const staged = git(['diff', '--cached', '--name-only', '-z']).toString('utf8').split('\0').filter(Boolean)
const nexusRuntimeFiles = staged.filter((file) =>
  file === '.opencode' ||
  file.startsWith('.opencode/') ||
  file === '.nexus-opencode-home' ||
  file.startsWith('.nexus-opencode-home/')
)
if (nexusRuntimeFiles.length) {
  reject(
    'nexus-runtime-path',
    'Nexus runtime files (.opencode and .nexus-opencode-home) are not project work and cannot be committed.'
  )
}
for (const rule of rules) {
  if (!rule || rule.enabled === false) continue
  const matches = staged.filter((file) => glob(rule.pathPattern, file))
  let failed = false
  if (rule.kind === 'forbid-path') failed = matches.length > 0
  if (rule.kind === 'require-path') failed = matches.length === 0
  if (rule.kind === 'forbid-content' || rule.kind === 'require-content') {
    let expression
    try { expression = new RegExp(rule.contentPattern) } catch { reject(rule.id || 'invalid-rule', 'The configured content pattern is invalid. Contact the project owner.') }
    const contains = matches.some((file) => expression.test(stagedContent(file)))
    failed = rule.kind === 'forbid-content' ? contains : !contains
  }
  if (failed) reject(rule.id || 'unnamed-rule', rule.errorMessage || 'This commit does not satisfy the project policy.')
}

function stagedContent(file) {
  const result = spawnSync('git', ['show', ':' + file], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout : ''
}

function git(args) {
  const result = spawnSync('git', args, { encoding: null })
  if (result.status !== 0) {
    process.stderr.write(result.stderr ? result.stderr.toString() : 'Nexus could not inspect staged files.\n')
    process.exit(1)
  }
  return result.stdout || Buffer.alloc(0)
}

function glob(pattern, value) {
  const escaped = String(pattern)
    .replace(/[.+^\x24{}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '(?:.*/)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
  return new RegExp('^' + escaped + '$').test(value)
}

function reject(ruleId, message) {
  process.stderr.write('NEXUS_COMMIT_REJECTED [' + ruleId + ']: ' + message + '\n')
  process.stderr.write('Fix the violation and retry git commit. Do not use --no-verify.\n')
  process.exit(1)
}
`
