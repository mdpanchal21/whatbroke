// Drizzle can create and apply migrations, but can't list or undo them. These two functions fill that gap.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { desc, eq, sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { bigint, pgSchema, serial, text } from 'drizzle-orm/pg-core'
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import type { Pool } from 'pg'
import { MIGRATIONS, withMigrationLock } from '../src/database/database.js'

// Drizzle's own list of applied migrations. created_at is the "when" value from the journal.
const history = pgSchema('drizzle').table('__drizzle_migrations', {
  id: serial('id').primaryKey(),
  hash: text('hash').notNull(),
  when: bigint('created_at', { mode: 'number' }),
})
type Entry = { idx: number; when: number; tag: string }

const readJson = async (folder: string, file: string) => JSON.parse(await readFile(join(folder, 'meta', file), 'utf8'))
const readEntries = async (folder: string): Promise<Entry[]> => (await readJson(folder, '_journal.json')).entries
const snapshot = (folder: string, idx: number) => readJson(folder, `${String(idx).padStart(4, '0')}_snapshot.json`)

const hasHistory = async (db: Pick<NodePgDatabase, 'execute'>) =>
  (await db.execute(sql`SELECT to_regclass('drizzle.__drizzle_migrations') AS t`)).rows[0]!.t !== null

/** Every migration file, and whether this database has it. */
export async function listMigrations(pool: Pool, folder = MIGRATIONS) {
  const db = drizzle(pool)
  const rows = (await hasHistory(db)) ? await db.select().from(history) : []
  const applied = new Set(rows.map((r) => r.when))
  return (await readEntries(folder)).map((e) => ({ name: e.tag, applied: applied.has(e.when) }))
}

/**
 * Undoes the newest applied migration, all or nothing. The steps are worked out by comparing Drizzle's snapshots, so
 * tables and columns come back empty: deleted data can't be restored. Returns null if nothing was undone.
 */
export const revertLastMigration = (
  pool: Pool,
  confirm: (name: string, statements: string[]) => Promise<boolean>,
  folder = MIGRATIONS,
) =>
  withMigrationLock(pool, async (db) => {
    const [last] = (await hasHistory(db)) ? await db.select().from(history).orderBy(desc(history.when)).limit(1) : []
    if (!last) return null
    const entry = (await readEntries(folder)).find((e) => e.when === last.when)
    if (!entry) throw new Error('The newest migration in this database has no file here. Switch to the branch that has it.')

    const before = entry.idx === 0 ? generateDrizzleJson({}) : await snapshot(folder, entry.idx - 1)
    const statements = await generateMigration(await snapshot(folder, entry.idx), before)
    if (!(await confirm(entry.tag, statements))) return null
    await db.transaction(async (tx) => {
      for (const statement of statements) await tx.execute(sql.raw(statement))
      await tx.delete(history).where(eq(history.id, last.id))
    })
    return entry.tag
  })
