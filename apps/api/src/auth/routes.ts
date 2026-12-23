import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import { Router, type CookieOptions, type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Database } from '../database/database.js'
import { UserError } from '../errors.js'
import { hashPassword, verifyPassword } from './password.js'
import { sessions, users } from '../database/schema.js'

const COOKIE = 'session'
const SESSION_MS = 7 * 24 * 60 * 60 * 1000

export type User = { id: string; email: string }
export const currentUser = (res: Response): User => res.locals.user

const email = z.string('Enter your email').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email'))
const signupBody = z.object({
  email,
  password: z
    .string('Enter a password')
    .min(8, 'Use at least 8 characters for your password')
    .max(200, 'That password is too long'),
})
const loginBody = z.object({ email, password: z.string('Enter your password').max(200) })

const hashToken = (token: string) => createHash('sha256').update(token).digest()

export function requireUser(db: Database): RequestHandler {
  return async (req, res, next) => {
    const token = req.cookies?.[COOKIE]
    if (typeof token === 'string') {
      const [user] = await db
        .select({ id: users.id, email: users.email })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, sql`now()`)))
      if (user) {
        res.locals.user = user
        return next()
      }
    }
    throw new UserError(401, 'Please log in')
  }
}

export function authRouter(db: Database, { cookieSecure }: { cookieSecure: boolean }) {
  const router = Router()
  // Checked when the email is unknown, so both cases take the same time.
  const dummyHash = hashPassword(randomBytes(16).toString('hex'))
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: cookieSecure, path: '/' }

  const startSession = async (res: Response, userId: string) => {
    const token = randomBytes(32).toString('base64url')
    await db.delete(sessions).where(and(eq(sessions.userId, userId), lte(sessions.expiresAt, sql`now()`)))
    await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + SESSION_MS) })
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_MS })
  }

  // Counted per email, because attackers can change IP address.
  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) =>
      String(req.body?.email ?? '')
        .trim()
        .toLowerCase(),
    message: { error: 'Too many failed logins. Please wait 15 minutes and try again.' },
  })

  router.post('/signup', async (req, res) => {
    const body = signupBody.parse(req.body)
    const [user] = await db
      .insert(users)
      .values({ email: body.email, passwordHash: await hashPassword(body.password) })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id, email: users.email })
    if (!user) throw new UserError(409, 'An account with this email already exists')
    await startSession(res, user.id)
    res.status(201).json({ user })
  })

  router.post('/login', loginLimit, async (req, res) => {
    const body = loginBody.parse(req.body)
    const [user] = await db.select().from(users).where(eq(users.email, body.email))
    const ok = await verifyPassword(body.password, user?.passwordHash ?? (await dummyHash))
    if (!user || !ok) throw new UserError(401, 'Wrong email or password')
    await startSession(res, user.id)
    res.json({ user: { id: user.id, email: user.email } })
  })

  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[COOKIE]
    if (typeof token === 'string') await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)))
    res.clearCookie(COOKIE, cookie).status(204).end()
  })

  router.get('/me', requireUser(db), (_req, res) => void res.json({ user: currentUser(res) }))
  return router
}
