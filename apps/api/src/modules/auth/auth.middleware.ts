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

const emailKey = (req: Request) =>
  String(req.body?.email ?? '')
    .trim()
    .toLowerCase()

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
  createPasswordLimit(emailKey, 'Too many failed logins. Please wait 15 minutes and try again.')

/** Nobody can fill someone's inbox with reset emails. Every request counts, also for an email we don't know. */
export const createForgotPasswordLimit = () =>
  rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    keyGenerator: emailKey,
    message: { error: 'Too many requests for this email. Please wait an hour and try again.' },
  })

/** Every page of older lines runs a command on the user's server. Far more than anyone clicks. Use after requireUser. */
export const createOlderLinesLimit = () =>
  rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    keyGenerator: (_req, res) => currentUser(res).id,
    message: { error: 'Too many requests. Please wait a minute and try again.' },
  })

/** The login limit for someone who found a logged-in browser and tries to guess the current password. Use after requireUser. */
export const createChangePasswordLimit = () =>
  createPasswordLimit((_req, res) => currentUser(res).id, 'Too many failed tries. Please wait 15 minutes and try again.')
