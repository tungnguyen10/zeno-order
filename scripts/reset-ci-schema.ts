import { sql } from 'drizzle-orm'
import { closeDb, getDb } from '../server/db/client'
import { attestBranch, safeErrorSummary } from './lib/branch-attestation.mjs'

// Schema-only branches contain no production rows, including migration history.
// Schema-only clones retain empty neon_auth DDL but no Auth integration.
// Refuse any Auth rows before removing that empty schema for fresh CI-only provisioning.
// Neon may hand that schema to its own role; CI then cannot drop it. CI runs with
// auth: false and migrations only touch public, so a verified-empty neon_auth the
// CI role does not own is left in place instead.
// On failure, print the stage and a redacted cause so a red CI run says what broke.
let stage = 'scope check'
const pgCode = (error: unknown): string | undefined => {
  for (let current = error, depth = 0; current instanceof Error && depth < 3; current = current.cause, depth++) {
    const code: unknown = (current as Error & { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return undefined
}
try {
  const branch = process.env.CI_BRANCH
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.ZENO_TEST_DB !== '1' || !branch || !/^ci-\d+-[a-z0-9-]+$/.test(branch) || process.env.NEON_BRANCH !== branch) throw new Error('CI-only schema reset refused')
  stage = 'branch attestation'
  attestBranch(branch, process.env.DATABASE_URL)
  stage = 'managed Auth emptiness check'
  const db = getDb()
  const tables = await db.execute<{ tablename: string }>(sql`select tablename from pg_tables where schemaname = 'neon_auth'`)
  for (const { tablename } of tables.rows) {
    const quoted = '"' + tablename.replaceAll('"', '""') + '"'
    const result = await db.execute<{ occupied: boolean }>(sql.raw(`select exists(select 1 from neon_auth.${quoted} limit 1) as occupied`))
    if (result.rows[0]?.occupied !== false) throw new Error(`Refusing to remove populated managed Auth schema (table ${tablename})`)
  }
  stage = 'schema rebuild'
  // DROP needs the owner's privileges, not bare membership: on Neon the CI role can be
  // a member of the provider role without INHERIT, so check USAGE and still treat a
  // permission refusal on this one statement as "not ours".
  const owner = await db.execute<{ owned: boolean }>(sql`select pg_has_role(nspowner, 'USAGE') as owned from pg_namespace where nspname = 'neon_auth'`)
  let dropAuth = owner.rows[0]?.owned === true
  if (dropAuth) {
    try { await db.execute(sql`drop schema if exists neon_auth cascade`) }
    catch (error) {
      if (pgCode(error) !== '42501') throw error
      dropAuth = false
    }
  }
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`)
  console.log(dropAuth || !owner.rows.length
    ? 'Rebuilt empty app schemas on attested CI branch'
    : 'Rebuilt empty app schemas on attested CI branch; left the empty provider-owned neon_auth schema in place')
}
catch (error) {
  console.error(`CI schema reset refused or failed at ${stage}`)
  console.error(safeErrorSummary(error))
  process.exitCode = 1
}
finally { await closeDb() }
