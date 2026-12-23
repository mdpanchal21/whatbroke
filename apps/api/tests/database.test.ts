import pg from 'pg'
import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { runMigrations } from '../src/migrations.js'
import { createTestDatabase, options } from './helpers.js'

const { pool, close } = await createTestDatabase()
afterAll(close)

const id = async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0].id as string
const addUser = (email: string) =>
  id('INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id', [email, 'x'])
const addConnection = (userId: string) =>
  id("INSERT INTO aws_connections (user_id, name, region) VALUES ($1, 'prod', 'ap-south-1') RETURNING id", [userId])
const addServer = (userId: string, connectionId: string) =>
  id("INSERT INTO servers (user_id, connection_id, instance_id) VALUES ($1, $2, 'i-0123456789abcdef0') RETURNING id", [
    userId,
    connectionId,
  ])
const FOREIGN_KEY = { code: '23503' }
const CHECK = { code: '23514' }

describe('database', () => {
  it('runs migrations only once', async () => {
    expect(await runMigrations(pool)).toEqual([])
  })

  it("refuses to attach a server to another user's connection", async () => {
    const [alice, bob] = [await addUser('alice@test.dev'), await addUser('bob@test.dev')]
    const connection = await addConnection(alice)
    await expect(addServer(bob, connection)).rejects.toMatchObject(FOREIGN_KEY)
    await expect(addServer(alice, connection)).resolves.toBeTruthy()
  })

  it('deletes everything a user owns with the user', async () => {
    const user = await addUser('carol@test.dev')
    await addServer(user, await addConnection(user))
    await pool.query('DELETE FROM users WHERE id = $1', [user])
    for (const table of ['aws_connections', 'servers']) {
      const { rowCount } = await pool.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [user])
      expect(rowCount, table).toBe(0)
    }
  })

  it('rejects a bad role ARN and a connection marked connected without a role', async () => {
    const connection = await addConnection(await addUser('dave@test.dev'))
    await expect(
      pool.query("UPDATE aws_connections SET role_arn = 'not-an-arn' WHERE id = $1", [connection]),
    ).rejects.toMatchObject(CHECK)
    await expect(
      pool.query("UPDATE aws_connections SET status = 'connected' WHERE id = $1", [connection]),
    ).rejects.toMatchObject(CHECK)
  })
})

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(createApp(pool, options)).get('/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ api: 'ok', database: 'ok' })
  })

  it('returns 503 when the database is unreachable', async () => {
    const dead = new pg.Pool({ connectionString: 'postgres://x:x@127.0.0.1:1/x' })
    const res = await request(createApp(dead, options)).get('/health')
    expect(res.status).toBe(503)
    await dead.end()
  })
})
