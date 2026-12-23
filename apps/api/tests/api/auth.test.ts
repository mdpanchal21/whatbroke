import { eq } from 'drizzle-orm'
import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { sessions, users } from '../../src/database/schema.js'
import { options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)
const app = createApp(db, options)
const account = (email: string) => ({ name: 'Asha', email, password: 'correct horse' })

describe('accounts', () => {
  it('signs up, stays logged in, and logs out for real', async () => {
    const agent = request.agent(app)
    const signup = await agent.post('/auth/signup').send(account(' Asha@Test.dev '))
    expect(signup.status).toBe(201)
    expect(signup.body).toEqual({ user: { id: expect.any(String), email: 'asha@test.dev', name: 'Asha' } })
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
    const [saved] = await db
      .select()
      .from(users)
      .innerJoin(sessions, eq(sessions.userId, users.id))
      .where(eq(users.email, 'secret@test.dev'))
    expect(saved!.users.passwordHash).toMatch(/^scrypt\$/)
    expect(saved!.users.passwordHash).not.toContain('correct horse')
    expect(saved!.sessions.tokenHash.toString('latin1')).not.toContain(token)
  })

  it('needs every field at signup, and says which one is missing', async () => {
    const error = async (change: object) => {
      const res = await request(app)
        .post('/auth/signup')
        .send({ ...account('fields@test.dev'), ...change })
      return [res.status, res.body.error]
    }
    expect(await error({ name: undefined })).toEqual([400, 'Enter your name'])
    expect(await error({ email: undefined })).toEqual([400, 'Enter your email'])
    expect(await error({ email: '' })).toEqual([400, 'Enter a valid email'])
    expect(await error({ password: undefined })).toEqual([400, 'Enter a password'])
    expect((await error({ password: '' }))[0]).toBe(400)
    expect(await error({ password: ' '.repeat(8) })).toEqual([400, "Your password can't be only spaces"])
    expect((await error({}))[0]).toBe(201)
  })

  it('refuses duplicates, weak passwords and bad emails', async () => {
    await request(app).post('/auth/signup').send(account('dup@test.dev'))
    expect((await request(app).post('/auth/signup').send(account('DUP@test.dev'))).status).toBe(409)
    expect(
      (
        await request(app)
          .post('/auth/signup')
          .send({ ...account('a@test.dev'), password: 'short' })
      ).status,
    ).toBe(400)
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
    const { user } = (await agent.get('/auth/me')).body
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.userId, user.id))
    expect((await agent.get('/auth/me')).status).toBe(401)
  })

  it('slows down password guessing for one email only', async () => {
    const limited = createApp(db, options)
    await request(limited).post('/auth/signup').send(account('target@test.dev'))
    const guesses = await Promise.all(
      Array.from({ length: 11 }, () =>
        request(limited).post('/auth/login').send({ email: 'target@test.dev', password: 'guess' }),
      ),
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

  it('needs a name at signup, which can be changed later and is not unique', async () => {
    const signup = (name: unknown) =>
      request(app)
        .post('/auth/signup')
        .send({ ...account('name@test.dev'), name })
    for (const name of [undefined, '', '   ', 'x'.repeat(51), 'a\u0000b', 'a\nb', {}]) {
      expect((await signup(name)).status).toBe(400)
    }
    expect((await signup('')).body).toEqual({ error: 'Enter your name' })

    const [agent, other] = [request.agent(app), request.agent(app)]
    await agent.post('/auth/signup').send({ ...account('name@test.dev'), name: '  Zoë नेहा 😀 ' })
    await other.post('/auth/signup').send(account('name2@test.dev'))
    const name = async (who: typeof agent) => (await who.get('/auth/me')).body.user.name
    expect(await name(agent)).toBe('Zoë नेहा 😀')
    expect((await agent.put('/auth/name').send({ name: ' ' })).status).toBe(400)
    expect((await agent.put('/auth/name').send({ name: 'Asha' })).status).toBe(204)
    expect([await name(agent), await name(other)]).toEqual(['Asha', 'Asha'])
    await agent.put('/auth/name').send({ name: 'Only me' })
    expect([await name(agent), await name(other)]).toEqual(['Only me', 'Asha'])
    expect((await request(app).post('/auth/login').send(account('name@test.dev'))).body.user.name).toBe('Only me')
  })

  it('changes the password, logs out every other device, and stays logged in here', async () => {
    const [laptop, phone] = [request.agent(app), request.agent(app)]
    const oldCookie = (await laptop.post('/auth/signup').send(account('change@test.dev'))).headers['set-cookie']![0]!
    await phone.post('/auth/login').send(account('change@test.dev'))
    const res = await laptop.put('/auth/password').send({ currentPassword: 'correct horse', newPassword: 'battery staple' })
    expect([res.status, res.text]).toEqual([204, ''])
    expect((await laptop.get('/auth/me')).body.user.email).toBe('change@test.dev')
    expect((await phone.get('/auth/me')).status).toBe(401)
    expect((await request(app).get('/auth/me').set('Cookie', oldCookie.split(';')[0]!)).status).toBe(401)

    const loginWith = async (password: string) =>
      (await request(app).post('/auth/login').send({ email: 'change@test.dev', password })).status
    expect([await loginWith('correct horse'), await loginWith('battery staple')]).toEqual([401, 200])
  })

  it('refuses a wrong current password and a bad new one, and changes nothing', async () => {
    const [agent, other] = [request.agent(app), request.agent(app)]
    await agent.post('/auth/signup').send(account('keep@test.dev'))
    await other.post('/auth/signup').send(account('other@test.dev'))
    const change = async (currentPassword: unknown, newPassword: unknown) => {
      const res = await agent.put('/auth/password').send({ currentPassword, newPassword })
      return [res.status, res.body.error]
    }
    expect(await change('wrong', 'battery staple')).toEqual([400, 'Your current password is wrong'])
    expect(await change('correct horse', 'short')).toEqual([400, 'Use at least 8 characters for your password'])
    expect((await change('correct horse', 'correct horse'))[0]).toBe(400)
    expect((await change(undefined, 'battery staple'))[0]).toBe(400)
    expect((await change({}, []))[0]).toBe(400)
    expect((await request(app).post('/auth/login').send(account('keep@test.dev'))).status).toBe(200)
    expect((await other.get('/auth/me')).status).toBe(200)
  })

  it('slows down guessing the current password, for that user only', async () => {
    const limited = createApp(db, options)
    const [agent, other] = [request.agent(limited), request.agent(limited)]
    await agent.post('/auth/signup').send(account('guess@test.dev'))
    await other.post('/auth/signup').send(account('calm@test.dev'))
    const guess = () => agent.put('/auth/password').send({ currentPassword: 'guess', newPassword: 'battery staple' })
    const guesses = await Promise.all(Array.from({ length: 11 }, guess))
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(1)
    const change = { currentPassword: 'correct horse', newPassword: 'battery staple' }
    expect((await agent.put('/auth/password').send(change)).status).toBe(429)
    expect((await other.put('/auth/password').send(change)).status).toBe(204)
  })

  it('creates one account when the same signup is sent twice at once', async () => {
    const send = () => request(app).post('/auth/signup').send(account('race@test.dev'))
    const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 409])
  })

  it('sends the cookie only over HTTPS when that is switched on', async () => {
    const secure = createApp(db, { ...options, cookieSecure: true })
    const res = await request(secure).post('/auth/signup').send(account('https@test.dev'))
    expect(res.headers['set-cookie']![0]).toMatch(/; Secure/)
  })
})
