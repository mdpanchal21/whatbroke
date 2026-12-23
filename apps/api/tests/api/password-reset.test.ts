import { eq, sql } from 'drizzle-orm'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { passwordResets, users } from '../../src/database/schema.js'
import type { Email } from '../../src/shared/mailer.js'
import { options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)
const sent = vi.fn(async (_email: Email) => {})
const withMail = { ...options, mailer: { send: sent } }
const app = createApp(db, withMail)
beforeEach(() => void sent.mockClear())

const OLD = 'correct horse'
const NEW = 'battery staple'
let count = 0
async function signUp() {
  const email = `reset${++count}@test.dev`
  const agent = request.agent(app)
  await agent.post('/auth/signup').send({ name: 'Asha', email, password: OLD })
  return { agent, email }
}
const forgot = (email: unknown, to = app) => request(to).post('/auth/forgot-password').send({ email })
const reset = (token: unknown, newPassword: unknown = NEW) =>
  request(app).post('/auth/reset-password').send({ token, newPassword })
const loginStatus = async (email: string, password: string) =>
  (await request(app).post('/auth/login').send({ email, password })).status
/** Asks for a link and returns the token inside the email. */
async function link(email: string) {
  const before = sent.mock.calls.length
  expect((await forgot(email)).status).toBe(204)
  await vi.waitFor(() => expect(sent.mock.calls.length).toBe(before + 1))
  return sent.mock.lastCall![0].text.match(/https:\/\/whatbroke\.test\/reset-password#([\w-]{43})\n/)![1]!
}

describe('forgot password', () => {
  it('emails a link that sets a new password, logs in here and logs out everywhere else', async () => {
    const { agent, email } = await signUp()
    const token = await link(` ${email.toUpperCase()} `)
    expect(sent.mock.lastCall![0].to).toBe(email)
    const saved = await db.select().from(passwordResets)
    expect(saved.map((r) => r.tokenHash.toString('latin1')).join()).not.toContain(token)

    const here = request.agent(app)
    const res = await here.post('/auth/reset-password').send({ token, newPassword: NEW })
    expect([res.status, res.text]).toEqual([204, ''])
    expect((await here.get('/auth/me')).body.user.email).toBe(email)
    expect((await agent.get('/auth/me')).status).toBe(401)
    expect([await loginStatus(email, OLD), await loginStatus(email, NEW)]).toEqual([401, 200])
  })

  it('uses each link once, even when it is sent twice at the same time', async () => {
    const { email } = await signUp()
    const token = await link(email)
    const statuses = (await Promise.all([reset(token), reset(token, 'another password')])).map((r) => r.status)
    expect(statuses.sort()).toEqual([204, 400])
    expect((await reset(token)).body.error).toContain('expired or was already used')
  })

  it('refuses an old, expired or made-up link', async () => {
    const { agent, email } = await signUp()
    const first = await link(email)
    const second = await link(email)
    expect((await reset(first)).status).toBe(400)
    await db.update(passwordResets).set({ expiresAt: sql`now() - interval '1 second'` })
    expect((await reset(second)).status).toBe(400)
    for (const token of [undefined, '', 'made-up', 'x'.repeat(300), {}]) expect((await reset(token)).status).toBe(400)

    // Changing the password in the settings also ends an open link.
    const third = await link(email)
    await agent.put('/auth/password').send({ currentPassword: OLD, newPassword: NEW })
    expect((await reset(third, 'another password')).status).toBe(400)
    expect(await loginStatus(email, NEW)).toBe(200)
  })

  it('keeps the link when the new password is too weak', async () => {
    const { email } = await signUp()
    const token = await link(email)
    expect((await reset(token, 'short')).status).toBe(400)
    expect((await reset(token)).status).toBe(204)
  })

  it('answers the same for an unknown email, and sends nothing', async () => {
    const { email } = await signUp()
    const [known, unknown] = [await forgot(email), await forgot('nobody@test.dev')]
    expect([known.status, known.text]).toEqual([unknown.status, unknown.text])
    await vi.waitFor(() => expect(sent).toHaveBeenCalled())
    expect(sent.mock.calls.map(([mail]) => mail.to)).toEqual([email])
    expect((await forgot('nope')).status).toBe(400)
    expect((await forgot(undefined)).status).toBe(400)
  })

  it('limits the emails to one address', async () => {
    const { email } = await signUp()
    for (let i = 0; i < 5; i++) expect((await forgot(email)).status).toBe(204)
    expect((await forgot(email.toUpperCase())).status).toBe(429)
    expect((await forgot('someone-else@test.dev')).status).toBe(204)
  })

  it('never uses the address of the request or the name in the email', async () => {
    const { email } = await signUp()
    await db.update(users).set({ name: 'Visit evil.test' }).where(eq(users.email, email))
    await request(app).post('/auth/forgot-password').set('Host', 'evil.test').set('X-Forwarded-Host', 'evil.test').send({ email })
    await vi.waitFor(() => expect(sent).toHaveBeenCalled())
    expect(JSON.stringify(sent.mock.lastCall)).not.toContain('evil')
  })

  it('says so when no email account is set up, and hides a failed email from the visitor', async () => {
    const { email } = await signUp()
    expect((await forgot(email, createApp(db, options))).status).toBe(503)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = createApp(db, { ...options, mailer: { send: async () => Promise.reject(new Error('no mail server')) } })
    expect((await forgot(email, broken)).status).toBe(204)
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    log.mockRestore()
  })
})
