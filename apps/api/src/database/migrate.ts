import pg from 'pg'
import { config } from '../shared/config.js'
import { runMigrations } from './database.js'

const pool = new pg.Pool({ connectionString: config.DATABASE_URL })
try {
  await runMigrations(pool)
  console.log('Database is up to date')
} finally {
  await pool.end()
}
