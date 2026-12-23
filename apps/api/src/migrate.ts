import pg from 'pg'
import { config } from './config.js'
import { runMigrations } from './migrations.js'

const pool = new pg.Pool({ connectionString: config.DATABASE_URL })
try {
  const applied = await runMigrations(pool)
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date')
} finally {
  await pool.end()
}
