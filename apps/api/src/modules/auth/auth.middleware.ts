import type { Request, RequestHandler, Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { UserError } from '../../shared/errors.js'
import type { AuthService, User } from './auth.service.js'

export const SESSION_COOKIE = 'session'

export const sessionToken = (req: Request): string | undefined => {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  return typeof token === 'string' ? token : undefined
}

/** The logged-in user. Only use this on routes behind requireUser. */
export const currentUser = (res: Response): User => res.locals.user

export const requireUser =
  (auth: AuthService): RequestHandler =>
  async (req, res, next) => {
    const token = sessionToken(req)
    const user = token === undefined ? undefined : await auth.findUser(token)
    if (!user) throw new UserError(401, 'Please log in')
    res.locals.user = user
    next()
  }

const createPasswordLimit = (keyGenerator: (req: Request, res: Response) => string, error: string) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator,
    message: { error },
  })

/** Slows down password guessing. Counted per email, because attackers can change IP address. */
export const createLoginLimit = () =>
  createPasswordLimit(
    (req) =>
      String(req.body?.email ?? '')
        .trim()
        .toLowerCase(),
    'Too many failed logins. Please wait 15 minutes and try again.',
  )

/** The same for someone who found a logged-in browser and tries to guess the current password. Use after requireUser. */
export const createChangePasswordLimit = () =>
  createPasswordLimit((_req, res) => currentUser(res).id, 'Too many failed tries. Please wait 15 minutes and try again.')
