import { eq } from 'drizzle-orm'
import pg from 'pg'
import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { createDatabase } from '../../src/database/database.js'
import { users } from '../../src/database/schema.js'
import { login, options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)
const app = createApp(db, options)

/** Every route in the API. Add new routes here, and say whether they need a login. */
const ROUTES = [
  ['GET', '/health', 'public'],
  ['GET', '/connect-template.json', 'public'],
  ['POST', '/auth/signup', 'public'],
  ['POST', '/auth/login', 'public'],
  ['POST', '/auth/logout', 'public'],
  ['POST', '/auth/forgot-password', 'public'],
  ['POST', '/auth/reset-password', 'public'],
  ['GET', '/auth/me', 'login'],
  ['PUT', '/auth/name', 'login'],
  ['PUT', '/auth/password', 'login'],
  ['GET', '/connections', 'login'],
  ['POST', '/connections', 'login'],
  ['POST', '/connections/demo', 'login'],
  ['GET', '/connections/:id', 'login'],
  ['DELETE', '/connections/:id', 'login'],
  ['GET', '/connections/:id/setup-guide.pdf', 'login'],
  ['POST', '/connections/:id/connect', 'login'],
  ['POST', '/connections/:id/refresh', 'login'],
  ['PUT', '/connections/:id/name', 'login'],
  ['PUT', '/connections/:id/save-logs', 'login'],
  ['GET', '/servers/:id', 'login'],
  ['GET', '/servers/:id/log', 'login'],
  ['GET', '/servers/:id/log/older', 'login'],
  ['GET', '/servers/:id/saved-log', 'login'],
  ['DELETE', '/servers/:id/saved-log', 'login'],
  ['GET', '/problems', 'login'],
  ['GET', '/problems/:id', 'login'],
  ['PUT', '/problems/:id/fixed', 'login'],
] as const
const ID = '4af5a543-de3f-48e2-bd61-69ab7432f25c'
const call = (client: ReturnType<typeof request>, method: string, path: string) =>
  client[method.toLowerCase() as 'get' | 'post' | 'put' | 'delete'](path)

type Layer = { route?: { path: string; methods: Record<string, boolean> }; handle: { stack?: Layer[] } }
const countRoutes = (stack: Layer[]): number =>
  stack.reduce((n, l) => n + (l.route ? Object.keys(l.route.methods).length : countRoutes(l.handle.stack ?? [])), 0)

describe('every route', () => {
  it('is in the list above, so a new route cannot be forgotten', () => {
    expect(countRoutes((app as unknown as { router: { stack: Layer[] } }).router.stack)).toBe(ROUTES.length)
  })

  it.each(ROUTES.filter((r) => r[2] === 'login'))('%s %s needs a login', async (method, path) => {
    const res = await call(request(app), method, path.replace(':id', ID))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'Please log in' })
  })

  it.each(ROUTES.filter((r) => r[1].includes(':id')))('%s %s gives 404 for an unknown or broken ID', async (method, path) => {
    const agent = await login(app)
    for (const id of [ID, 'not-an-id', "'; DROP TABLE users; --"]) {
      const res = await agent[method.toLowerCase() as 'get'](path.replace(':id', encodeURIComponent(id)))
      expect(res.status, id).toBe(404)
    }
  })
})

describe('security headers', () => {
  it('are sent with every reply, including errors', async () => {
    for (const path of ['/health', '/nothing-here']) {
      const { headers } = await request(app).get(path)
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['content-security-policy']).toContain("default-src 'self'")
      expect(headers).not.toHaveProperty('x-powered-by')
    }
  })

  it('ask for HTTPS only when the site uses it', async () => {
    const secure = createApp(db, { ...options, cookieSecure: true })
    expect((await request(app).get('/health')).headers).not.toHaveProperty('strict-transport-security')
    expect((await request(secure).get('/health')).headers).toHaveProperty('strict-transport-security')
  })
})

describe('bad requests', () => {
  it('answers unknown addresses with a JSON 404', async () => {
    const res = await request(app).get('/nothing-here')
    expect([res.status, res.body]).toEqual([404, { error: 'Not found' }])
  })

  it('refuses broken JSON and bodies that are too large', async () => {
    const send = (body: string) => request(app).post('/auth/login').set('Content-Type', 'application/json').send(body)
    const broken = await send('{"email":')
    expect([broken.status, broken.body]).toEqual([400, { error: 'Invalid request' }])
    const large = await send(JSON.stringify({ email: 'x'.repeat(200_000) }))
    expect([large.status, large.body]).toEqual([413, { error: 'Invalid request' }])
  })

  it('ignores a body that is not JSON, so another website cannot submit a form to us', async () => {
    const res = await request(app).post('/auth/signup').type('form').send({ email: 'form@test.dev', password: 'correct horse' })
    expect(res.status).toBe(400)
    expect(await db.$count(users, eq(users.email, 'form@test.dev'))).toBe(0)
  })
})

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(app).get('/health')
    expect([res.status, res.body]).toEqual([200, { api: 'ok', database: 'ok' }])
  })

  it('returns 503 when the database is unreachable', async () => {
    const dead = new pg.Pool({ connectionString: 'postgres://x:x@127.0.0.1:1/x' })
    const res = await request(createApp(createDatabase(dead), options)).get('/health')
    expect([res.status, res.body]).toEqual([503, { api: 'ok', database: 'down' }])
    await dead.end()
  })
})

describe('GET /connect-template.json', () => {
  it('downloads the AWS template', async () => {
    const res = await request(app).get('/connect-template.json')
    expect(res.status).toBe(200)
    expect(res.headers['content-disposition']).toContain('connect-template.json')
    expect(JSON.parse(res.text).Resources).toHaveProperty('WhatBrokeRole')
  })
})
