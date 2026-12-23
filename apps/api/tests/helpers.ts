import { randomBytes } from 'node:crypto'
import pg from 'pg'
import type { AppOptions } from '../src/app.js'
import { runMigrations } from '../src/migrations.js'

/** A throwaway database for one test file. The development database is never touched. */
export async function createTestDatabase() {
  const name = `whatbroke_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  await admin.query(`CREATE DATABASE ${name}`)
  const url = new URL(process.env.DATABASE_URL!)
  url.pathname = `/${name}`
  const pool = new pg.Pool({ connectionString: url.toString() })
  await runMigrations(pool)
  return {
    pool,
    close: async () => {
      await pool.end()
      await admin.query(`DROP DATABASE IF EXISTS ${name}`)
      await admin.end()
    },
  }
}

export const options: AppOptions = {
  aws: { listServers: async () => [] },
  demo: null,
  principalArn: '',
  cookieSecure: false,
}
