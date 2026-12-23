import { createHash, randomBytes } from 'node:crypto'
import { Router, type CookieOptions, type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { Pool } from 'pg'
import { z } from 'zod'
import { UserError } from './errors.js'
import { hashPassword, verifyPassword } from './password.js'

const COOKIE = 'session'
const SESSION_MS = 7 * 24 * 60 * 60 * 1000

export type User = { id: string; email: string }
export const currentUser = (res: Response): User => res.locals.user

const email = z.string('Enter your email').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email'))
const signupBody = z.object({
  email,
  password: z.string('Enter a password').min(8, 'Use at least 8 characters for your password').max(200, 'That password is too long'),
})
const loginBody = z.object({ email, password: z.string('Enter your password').max(200) })

const hashToken = (token: string) => createHash('sha256').update(token).digest()

export function requireUser(pool: Pool): RequestHandler {
  return async (req, res, next) => {
    const token = req.cookies?.[COOKIE]
    if (typeof token === 'string') {
      const { rows } = await pool.query<User>(
        `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [hashToken(token)],
      )
      if (rows[0]) {
        res.locals.user = rows[0]
        return next()
      }
    }
    throw new UserError(401, 'Please log in')
  }
}

export function authRouter(pool: Pool, { cookieSecure }: { cookieSecure: boolean }) {
  const router = Router()
  // Checked when the email is unknown, so both cases take the same time.
  const dummyHash = hashPassword(randomBytes(16).toString('hex'))
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: cookieSecure, path: '/' }

  const startSession = async (res: Response, userId: string) => {
    const token = randomBytes(32).toString('base64url')
    await pool.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [userId])
    await pool.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hashToken(token),
      userId,
      new Date(Date.now() + SESSION_MS),
    ])
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_MS })
  }

  // Counted per email, because attackers can change IP address.
  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => String(req.body?.email ?? '').trim().toLowerCase(),
    message: { error: 'Too many failed logins. Please wait 15 minutes and try again.' },
  })

  router.post('/signup', async (req, res) => {
    const body = signupBody.parse(req.body)
    const { rows } = await pool.query<User>(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING RETURNING id, email`,
      [body.email, await hashPassword(body.password)],
    )
    const user = rows[0]
    if (!user) throw new UserError(409, 'An account with this email already exists')
    await startSession(res, user.id)
    res.status(201).json({ user })
  })

  router.post('/login', loginLimit, async (req, res) => {
    const body = loginBody.parse(req.body)
    const { rows } = await pool.query<User & { password_hash: string }>(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [body.email],
    )
    const user = rows[0]
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await dummyHash))
    if (!user || !ok) throw new UserError(401, 'Wrong email or password')
    await startSession(res, user.id)
    res.json({ user: { id: user.id, email: user.email } })
  })

  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[COOKIE]
    if (typeof token === 'string') await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
    res.clearCookie(COOKIE, cookie).status(204).end()
  })

  router.get('/me', requireUser(pool), (_req, res) => void res.json({ user: currentUser(res) }))
  return router
}
