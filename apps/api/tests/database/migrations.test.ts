import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../../src/migrations.js'
import { createTestDatabase } from '../helpers/database.js'

const { pool, close } = await createTestDatabase()
const dir = await mkdtemp(join(tmpdir(), 'migrations-'))
const url = pathToFileURL(`${dir}/`)
afterAll(async () => {
  await close()
  await rm(dir, { recursive: true })
})
const exists = async (table: string) => (await pool.query('SELECT to_regclass($1) AS t', [table])).rows[0].t !== null

describe('migrations', () => {
  it('runs each file once, in order, even when two servers start together', async () => {
    await writeFile(join(dir, '101_second.sql'), 'ALTER TABLE t1 ADD COLUMN b int;')
    await writeFile(join(dir, '100_first.sql'), 'CREATE TABLE t1 (a int);')
    await writeFile(join(dir, 'notes.txt'), 'not SQL')
    const runs = await Promise.all([runMigrations(pool, url), runMigrations(pool, url)])
    expect(runs.flat()).toEqual(['100_first.sql', '101_second.sql'])
    expect(await runMigrations(pool, url)).toEqual([])
  })

  it('undoes a file that fails halfway, and can run it again after a fix', async () => {
    const file = join(dir, '102_broken.sql')
    await writeFile(file, 'CREATE TABLE t2 (a int); SELECT * FROM missing_table;')
    await expect(runMigrations(pool, url)).rejects.toThrow('102_broken.sql failed')
    expect(await exists('t2')).toBe(false)
    await writeFile(file, 'CREATE TABLE t2 (a int);')
    expect(await runMigrations(pool, url)).toEqual(['102_broken.sql'])
    expect(await exists('t2')).toBe(true)
  })
})
