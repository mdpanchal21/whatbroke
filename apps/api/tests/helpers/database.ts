import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { createDatabase, runMigrations } from '../../src/database/database.js'

/** A throwaway database for one test file. The development database is never touched. */
export async function createTestDatabase({ migrated = true } = {}) {
  const name = `whatbroke_test_${randomBytes(6).toString('hex')}`
  const adminPool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const admin = drizzle(adminPool)
  await admin.execute(sql`CREATE DATABASE ${sql.identifier(name)}`)
  const url = new URL(process.env.DATABASE_URL!)
  url.pathname = `/${name}`
  const pool = new pg.Pool({ connectionString: url.toString() })
  if (migrated) await runMigrations(pool)
  return {
    pool,
    db: createDatabase(pool),
    close: async () => {
      await pool.end()
      await admin.execute(sql`DROP DATABASE IF EXISTS ${sql.identifier(name)}`)
      await adminPool.end()
    },
  }
}
