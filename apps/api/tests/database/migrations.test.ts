import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import { afterAll, describe, expect, it } from 'vitest'
import { listMigrations, revertLastMigration } from '../../scripts/migration-tools.js'
import { runMigrations } from '../../src/database/database.js'
import * as schema from '../../src/database/schema.js'
import { createTestDatabase } from '../helpers/database.js'

const FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url))
const { pool, db, close } = await createTestDatabase({ migrated: false })
const dir = await mkdtemp(join(tmpdir(), 'migrations-'))
afterAll(async () => {
  await close()
  await rm(dir, { recursive: true })
})
const applied = async () => (await db.execute(sql`SELECT 1 FROM drizzle.__drizzle_migrations`)).rowCount
const exists = async (table: string) => (await db.execute(sql`SELECT to_regclass(${table}) AS t`)).rows[0]!.t !== null
const files = (await readdir(FOLDER)).filter((f) => f.endsWith('.sql'))

describe('migrations', () => {
  it('match schema.ts. If this fails, run: npm run migration:generate -w apps/api', async () => {
    const snapshots = (await readdir(join(FOLDER, 'meta'))).filter((f) => f.endsWith('_snapshot.json')).sort()
    const latest = JSON.parse(await readFile(join(FOLDER, 'meta', snapshots.at(-1)!), 'utf8'))
    expect(await generateMigration(latest, generateDrizzleJson(schema, latest.id))).toEqual([])
  })

  it('run once each, even when two servers start together', async () => {
    await Promise.all([runMigrations(pool), runMigrations(pool)])
    expect(await applied()).toBe(files.length)
    await runMigrations(pool)
    expect(await applied()).toBe(files.length)
  })

  it('undo one that fails halfway, and can run it again after a fix', async () => {
    await cp(FOLDER, dir, { recursive: true })
    const journalFile = join(dir, 'meta/_journal.json')
    const journal = JSON.parse(await readFile(journalFile, 'utf8'))
    const when = journal.entries.at(-1).when + 1
    journal.entries.push({ idx: journal.entries.length, version: '7', when, tag: '9999_broken', breakpoints: true })
    await writeFile(journalFile, JSON.stringify(journal))

    const file = join(dir, '9999_broken.sql')
    await writeFile(file, 'CREATE TABLE t2 (a int);\n--> statement-breakpoint\nSELECT * FROM missing_table;')
    await expect(runMigrations(pool, dir)).rejects.toThrow()
    expect(await exists('t2')).toBe(false)
    await writeFile(file, 'CREATE TABLE t2 (a int);')
    await runMigrations(pool, dir)
    expect(await exists('t2')).toBe(true)
  })
})

describe('show and revert', () => {
  const tables = async (on: typeof db) =>
    (await on.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.tablename)

  it('list, undo and re-apply every migration, newest first', async () => {
    const fresh = await createTestDatabase({ migrated: false })
    const yes = async () => true
    try {
      expect((await listMigrations(fresh.pool)).map((m) => m.applied)).toEqual(files.map(() => false))
      expect(await revertLastMigration(fresh.pool, yes)).toBeNull()

      await runMigrations(fresh.pool)
      const all = await listMigrations(fresh.pool)
      expect(all.map((m) => m.applied)).toEqual(files.map(() => true))
      const before = await tables(fresh.db)

      expect(await revertLastMigration(fresh.pool, async () => false)).toBeNull()
      expect(await tables(fresh.db)).toEqual(before)

      for (const { name } of all.reverse()) expect(await revertLastMigration(fresh.pool, yes)).toBe(name)
      expect(await tables(fresh.db)).toEqual([])
      await runMigrations(fresh.pool)
      expect(await tables(fresh.db)).toEqual(before)
    } finally {
      await fresh.close()
    }
  })

  it('refuses when the newest migration has no file here', async () => {
    // The test above left the "9999_broken" migration in this database, and it is not in the real folder.
    await expect(revertLastMigration(pool, async () => true)).rejects.toThrow('has no file here')
  })
})
