import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv, stripVTControlCharacters } from 'node:util'
import { spawn, spawnSync } from 'node:child_process'

const SENSITIVE_LINE = /secret|token|password|authorization|credential|api.?key/i

export function safeNeonDiagnostic(raw) {
  return stripVTControlCharacters(String(raw || ''))
    .split('\n').filter(line => !SENSITIVE_LINE.test(line))
    .slice(-8).join('\n').replace(/(?:https?|postgres(?:ql)?):\/\/\S+/gi, '[URL]')
    .replace(/[A-Za-z0-9+/_=-]{20,}/g, '[opaque]').slice(0, 1600)
}

/**
 * One CI failure, safe to print: error name, Postgres/Node code, message and the
 * Neon CLI exit code and stderr, walking at most three causes deep (Drizzle wraps
 * the Postgres error). Everything goes through safeNeonDiagnostic, so URLs,
 * long opaque values and any line naming a secret never reach the log; such a
 * line is replaced by a marker that keeps the error name and code.
 */
export function safeErrorSummary(error) {
  const parts = []
  let current = error
  for (let depth = 0; current && depth < 3; depth++) {
    if (current instanceof Error) {
      const code = typeof current.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(current.code) ? ` [${current.code}]` : ''
      parts.push(`${current.name}${code}: ${current.message}`)
      current = current.cause
      continue
    }
    if (typeof current === 'object') {
      if (Number.isInteger(current.exitCode)) parts.push(`Neon CLI exit code ${current.exitCode}`)
      if (typeof current.diagnostic === 'string' && current.diagnostic) parts.push(current.diagnostic)
    }
    break
  }
  // A withheld line still leaves a trace: "password authentication failed" must not vanish silently.
  const lines = parts.join('\n').split('\n').map(line => SENSITIVE_LINE.test(line) ? `${line.match(/^[\w.]+(?: \[[A-Z0-9_]+\])?:/)?.[0] ?? ''} [line withheld: sensitive keyword]`.trim() : line)
  return safeNeonDiagnostic(lines.join('\n')) || 'No safe diagnostic available'
}

export function neon(args, json = true) {
  const result = spawnSync('npx', ['-y', 'neon@8.4.1', ...args, '--project-id', process.env.NEON_PROJECT_ID, ...(json ? ['--output', 'json'] : [])], { encoding: 'utf8', maxBuffer: 5_000_000, timeout: 120_000 })
  if (result.error || result.status !== 0) throw new Error('Neon operation failed', { cause: { exitCode: result.status, diagnostic: safeNeonDiagnostic(result.stderr) } })
  return json ? JSON.parse(result.stdout) : result.stdout
}
/** Same as `neon(args, false)` without blocking, so independent CLI calls (one per Auth user) can overlap. */
export function neonAsync(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', ['-y', 'neon@8.4.1', ...args, '--project-id', process.env.NEON_PROJECT_ID], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-20_000) })
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000)
    child.on('error', (error) => { clearTimeout(timer); reject(new Error('Neon operation failed', { cause: { exitCode: null, diagnostic: safeNeonDiagnostic(error.message) } })) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(stdout)
      else reject(new Error('Neon operation failed', { cause: { exitCode: code, diagnostic: safeNeonDiagnostic(stderr) } }))
    })
  })
}
const identity = (value) => {
  const url = new URL(value)
  return url.hostname.replace('-pooler.', '.') + url.pathname
}
/** Pull the authoritative endpoint for an explicit project/branch; an env label alone is not proof. */
export function attestBranch(branch, expectedUrl) {
  if (!process.env.NEON_PROJECT_ID || !process.env.NEON_API_KEY || !branch) throw new Error(`Explicit Neon project, API access and branch required (missing: ${[!process.env.NEON_PROJECT_ID && 'project id', !process.env.NEON_API_KEY && 'Neon API access', !branch && 'branch'].filter(Boolean).join(', ')})`)
  const dir = mkdtempSync(join(tmpdir(), 'zeno-attest-'))
  try {
    const file = join(dir, 'branch.env')
    neon(['env', 'pull', '--branch', branch, '--file', file, '--service', 'postgres'], false)
    const env = parseEnv(readFileSync(file, 'utf8'))
    if (env.NEON_BRANCH !== branch || !env.DATABASE_URL || (expectedUrl && identity(env.DATABASE_URL) !== identity(expectedUrl))) throw new Error('Database endpoint does not belong to requested branch')
    return env
  }
  finally { rmSync(dir, { recursive: true, force: true }) }
}
