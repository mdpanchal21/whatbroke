import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import type { Database } from '../../database/database.js'
import { sessions, users } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import type { Credentials } from './auth.validation.js'
import { hashPassword, verifyPassword } from './password.js'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000

export type User = { id: string; email: string }
export type AuthService = ReturnType<typeof createAuthService>

const hashToken = (token: string) => createHash('sha256').update(token).digest()

/** Accounts and sessions. A session token is returned once, and only its hash is stored. */
export function createAuthService(db: Database) {
  // Checked when the email is unknown, so both cases take the same time.
  const dummyHash = hashPassword(randomBytes(16).toString('hex'))

  const startSession = async (userId: string) => {
    const token = randomBytes(32).toString('base64url')
    await db.delete(sessions).where(and(eq(sessions.userId, userId), lte(sessions.expiresAt, sql`now()`)))
    await db
      .update(users)
      .set({ lastLoginAt: sql`now()` })
      .where(eq(users.id, userId))
    await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + SESSION_MS) })
    return token
  }

  return {
    async signUp({ email, password }: Credentials) {
      const [user] = await db
        .insert(users)
        .values({ email, passwordHash: await hashPassword(password) })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id, email: users.email })
      if (!user) throw new UserError(409, 'An account with this email already exists')
      return { user, token: await startSession(user.id) }
    },

    async logIn({ email, password }: Credentials) {
      const [found] = await db.select().from(users).where(eq(users.email, email))
      const ok = await verifyPassword(password, found?.passwordHash ?? (await dummyHash))
      if (!found || !ok) throw new UserError(401, 'Wrong email or password')
      const user: User = { id: found.id, email: found.email }
      return { user, token: await startSession(user.id) }
    },

    async logOut(token: string) {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)))
    },

    /** The user this session belongs to, unless it has expired or was ended. */
    async findUser(token: string): Promise<User | undefined> {
      const [user] = await db
        .select({ id: users.id, email: users.email })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, sql`now()`)))
      return user
    },
  }
}
