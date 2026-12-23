import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import type { Pool } from 'pg'
import * as schema from './schema.js'

export type Database = NodePgDatabase<typeof schema>
export const createDatabase = (pool: Pool): Database => drizzle(pool, { schema })

export const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url))
const LOCK_ID = 72_410_01

/** Lets only one process change the tables at a time. A second one waits for the first. */
export async function withMigrationLock<T>(pool: Pool, work: (db: NodePgDatabase) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  const db = drizzle(client)
  try {
    await db.execute(sql`SELECT pg_advisory_lock(${LOCK_ID})`)
    return await work(db)
  } finally {
    await db.execute(sql`SELECT pg_advisory_unlock(${LOCK_ID})`).catch(() => {})
    client.release()
  }
}

/** Applies new migrations, all or none. */
export const runMigrations = (pool: Pool, migrationsFolder = MIGRATIONS) =>
  withMigrationLock(pool, (db) => migrate(db, { migrationsFolder }))
