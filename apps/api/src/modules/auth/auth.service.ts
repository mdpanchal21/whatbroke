import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import type { Database } from '../../database/database.js'
import { passwordResets, sessions, users } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import type { Mailer } from '../../shared/mailer.js'
import type { Credentials, NewAccount, PasswordChange, PasswordReset } from './auth.validation.js'
import { hashPassword, verifyPassword } from './password.js'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const RESET_MINUTES = 30

/** `appUrl` starts the links in emails. It comes from our settings, never from the request, which an attacker can change. */
export type AuthOptions = { mailer: Mailer; appUrl: string }

/** `name` is empty for accounts made before signup asked for it. */
export type User = { id: string; email: string; name: string }
export type AuthService = ReturnType<typeof createAuthService>

const hashToken = (token: string) => createHash('sha256').update(token).digest()

/** Accounts and sessions. A session token is returned once, and only its hash is stored. */
export function createAuthService(db: Database, { mailer, appUrl }: AuthOptions) {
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

  /** Saves the new password and ends every session and reset link. Returns a new session for this browser. */
  const replacePassword = async (tx: Pick<Database, 'insert' | 'update' | 'delete'>, userId: string, passwordHash: string) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId))
    await tx.delete(sessions).where(eq(sessions.userId, userId))
    await tx.delete(passwordResets).where(eq(passwordResets.userId, userId))
    return startSession(userId, tx)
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
        const [now] = await tx.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).for('update')
        if (now?.passwordHash !== user.passwordHash) throw new UserError(409, 'Your password was just changed somewhere else')
        return replacePassword(tx, userId, passwordHash)
      })
    },

    canSendEmail: () => mailer !== null,

    /** Emails a link to choose a new password. Does nothing for an unknown email. */
    async sendPasswordReset(email: string) {
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
      if (!user || !mailer) return
      const token = randomBytes(32).toString('base64url')
      const link = { tokenHash: hashToken(token), expiresAt: sql`now() + make_interval(mins => ${RESET_MINUTES})` }
      await db
        .insert(passwordResets)
        .values({ userId: user.id, ...link })
        .onConflictDoUpdate({ target: passwordResets.userId, set: link })
      await mailer.send({
        to: email,
        subject: 'Choose a new WhatBroke password',
        // The user's name is not used: anyone can sign up with your email and a name that is really a message.
        // The token is behind a #, so browsers never send it to a server or save it in a server log.
        text: [
          'Someone asked for a new password for your WhatBroke account.',
          `To choose one, open this link within ${RESET_MINUTES} minutes:`,
          `${appUrl}/reset-password#${token}`,
          "If it wasn't you, ignore this email. Your password stays the same.",
        ].join('\n\n'),
      })
    },

    /** Works once per link. The user proved to own the email, so this also logs them in. */
    async resetPassword({ token, newPassword }: PasswordReset) {
      const thisLink = and(eq(passwordResets.tokenHash, hashToken(token)), gt(passwordResets.expiresAt, sql`now()`))
      const refuse = () => new UserError(400, 'This link has expired or was already used. Ask for a new one.')
      // Checked first, because hashing a password is slow on purpose.
      if ((await db.$count(passwordResets, thisLink)) === 0) throw refuse()
      const passwordHash = await hashPassword(newPassword)
      return db.transaction(async (tx) => {
        const [used] = await tx.delete(passwordResets).where(thisLink).returning({ userId: passwordResets.userId })
        if (!used) throw refuse()
        return replacePassword(tx, used.userId, passwordHash)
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
