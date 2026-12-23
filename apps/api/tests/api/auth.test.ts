import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { pool, close } = await createTestDatabase()
afterAll(close)
const app = createApp(pool, options)
const account = (email: string) => ({ email, password: 'correct horse' })

describe('accounts', () => {
  it('signs up, stays logged in, and logs out for real', async () => {
    const agent = request.agent(app)
    const signup = await agent.post('/auth/signup').send(account(' Asha@Test.dev '))
    expect(signup.status).toBe(201)
    expect(signup.body).toEqual({ user: { id: expect.any(String), email: 'asha@test.dev' } })
    const cookie = signup.headers['set-cookie']![0]!
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Lax/)
    expect((await agent.get('/auth/me')).body.user.email).toBe('asha@test.dev')

    expect((await agent.post('/auth/logout')).status).toBe(204)
    // The old cookie must stop working on the server, not only in the browser.
    expect((await request(app).get('/auth/me').set('Cookie', cookie.split(';')[0]!)).status).toBe(401)
  })

  it('stores neither the password nor the session token', async () => {
    const res = await request(app).post('/auth/signup').send(account('secret@test.dev'))
    const token = res.headers['set-cookie']![0]!.match(/session=([^;]+)/)![1]!
    const { rows } = await pool.query(
      "SELECT u.password_hash, encode(s.token_hash, 'escape') AS token FROM users u JOIN sessions s ON s.user_id = u.id WHERE email = 'secret@test.dev'",
    )
    expect(rows[0].password_hash).toMatch(/^scrypt\$/)
    expect(rows[0].password_hash).not.toContain('correct horse')
    expect(rows[0].token).not.toContain(token)
  })

  it('refuses duplicates, weak passwords and bad emails', async () => {
    await request(app).post('/auth/signup').send(account('dup@test.dev'))
    expect((await request(app).post('/auth/signup').send(account('DUP@test.dev'))).status).toBe(409)
    expect((await request(app).post('/auth/signup').send({ email: 'a@test.dev', password: 'short' })).status).toBe(400)
    expect((await request(app).post('/auth/signup').send(account('not-an-email'))).status).toBe(400)
    expect((await request(app).post('/auth/signup')).status).toBe(400)
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await request(app).post('/auth/signup').send(account('real@test.dev'))
    const wrong = await request(app).post('/auth/login').send({ email: 'real@test.dev', password: 'wrong' })
    const unknown = await request(app).post('/auth/login').send(account('nobody@test.dev'))
    expect([wrong.status, unknown.status]).toEqual([401, 401])
    expect(wrong.body).toEqual(unknown.body)
    expect((await request(app).post('/auth/login').send(account('real@test.dev'))).status).toBe(200)
  })

  it('refuses an expired session', async () => {
    const agent = request.agent(app)
    await agent.post('/auth/signup').send(account('old@test.dev'))
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE email = 'old@test.dev')")
    expect((await agent.get('/auth/me')).status).toBe(401)
  })

  it('slows down password guessing for one email only', async () => {
    const limited = createApp(pool, options)
    await request(limited).post('/auth/signup').send(account('target@test.dev'))
    const guesses = await Promise.all(
      Array.from({ length: 11 }, () => request(limited).post('/auth/login').send({ email: 'target@test.dev', password: 'guess' })),
    )
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(1)
    expect((await request(limited).post('/auth/login').send(account('real@test.dev'))).status).toBe(200)
  })

  it('checks the login form, and copes with logging out twice', async () => {
    for (const body of [{}, { email: 'real@test.dev' }, { email: 'nope', password: 'x' }, { email: ['a'], password: {} }]) {
      expect((await request(app).post('/auth/login').send(body)).status).toBe(400)
    }
    expect((await request(app).post('/auth/logout')).status).toBe(204)
    expect((await request(app).get('/auth/me').set('Cookie', 'session=made-up')).status).toBe(401)
  })

  it('logs out only this device', async () => {
    const [laptop, phone] = [request.agent(app), request.agent(app)]
    await laptop.post('/auth/signup').send(account('two@test.dev'))
    await phone.post('/auth/login').send(account('two@test.dev'))
    await laptop.post('/auth/logout')
    expect((await laptop.get('/auth/me')).status).toBe(401)
    expect((await phone.get('/auth/me')).status).toBe(200)
  })

  it('creates one account when the same signup is sent twice at once', async () => {
    const send = () => request(app).post('/auth/signup').send(account('race@test.dev'))
    const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 409])
  })

  it('sends the cookie only over HTTPS when that is switched on', async () => {
    const secure = createApp(pool, { ...options, cookieSecure: true })
    const res = await request(secure).post('/auth/signup').send(account('https@test.dev'))
    expect(res.headers['set-cookie']![0]).toMatch(/; Secure/)
  })
})
