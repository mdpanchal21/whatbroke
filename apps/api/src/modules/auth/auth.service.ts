import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import type { Database } from '../../database/database.js'
import { sessions, users } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import type { Credentials, NewAccount, PasswordChange } from './auth.validation.js'
import { hashPassword, verifyPassword } from './password.js'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000

/** `name` is empty for accounts made before signup asked for it. */
export type User = { id: string; email: string; name: string }
export type AuthService = ReturnType<typeof createAuthService>

const hashToken = (token: string) => createHash('sha256').update(token).digest()

/** Accounts and sessions. A session token is returned once, and only its hash is stored. */
export function createAuthService(db: Database) {
  // Checked when the email is unknown, so both cases take the same time.
  const dummyHash = hashPassword(randomBytes(16).toString('hex'))

  const startSession = async (userId: string, tx: Pick<Database, 'insert' | 'update' | 'delete'> = db) => {
    const token = randomBytes(32).toString('base64url')
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), lte(sessions.expiresAt, sql`now()`)))
    await tx
      .update(users)
      .set({ lastLoginAt: sql`now()` })
      .where(eq(users.id, userId))
    await tx.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + SESSION_MS) })
    return token
  }

  return {
    async signUp({ name, email, password }: NewAccount) {
      const [user] = await db
        .insert(users)
        .values({ name, email, passwordHash: await hashPassword(password) })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id, email: users.email, name: users.name })
      if (!user) throw new UserError(409, 'An account with this email already exists')
      return { user, token: await startSession(user.id) }
    },

    async logIn({ email, password }: Credentials) {
      const [found] = await db.select().from(users).where(eq(users.email, email))
      const ok = await verifyPassword(password, found?.passwordHash ?? (await dummyHash))
      if (!found || !ok) throw new UserError(401, 'Wrong email or password')
      const user: User = { id: found.id, email: found.email, name: found.name }
      return { user, token: await startSession(user.id) }
    },

    async changeName(userId: string, name: string) {
      await db.update(users).set({ name }).where(eq(users.id, userId))
    },

    /** Ends every session, so whoever knew the old password is out. Returns a new session for this browser. */
    async changePassword(userId: string, { currentPassword, newPassword }: PasswordChange) {
      const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId))
      // Not 401: that would tell the website that the user is logged out.
      if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
        throw new UserError(400, 'Your current password is wrong')
      }
      if (currentPassword === newPassword) throw new UserError(400, 'Choose a password that is different from the current one')
      const passwordHash = await hashPassword(newPassword)
      return db.transaction(async (tx) => {
        const changed = await tx
          .update(users)
          .set({ passwordHash })
          .where(and(eq(users.id, userId), eq(users.passwordHash, user.passwordHash)))
        if (changed.rowCount !== 1) throw new UserError(409, 'Your password was just changed somewhere else')
        await tx.delete(sessions).where(eq(sessions.userId, userId))
        return startSession(userId, tx)
      })
    },

    async logOut(token: string) {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)))
    },

    /** The user this session belongs to, unless it has expired or was ended. */
    async findUser(token: string): Promise<User | undefined> {
      const [user] = await db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, sql`now()`)))
      return user
    },
  }
}
