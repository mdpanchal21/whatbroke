import { Router, type CookieOptions, type Response } from 'express'
import {
  createChangePasswordLimit,
  createForgotPasswordLimit,
  createLoginLimit,
  currentUser,
  requireUser,
  SESSION_COOKIE,
  sessionToken,
} from './auth.middleware.js'
import { SESSION_MS, type AuthService } from './auth.service.js'
import { UserError, logError } from '../../shared/errors.js'
import {
  changeNameBody,
  changePasswordBody,
  forgotPasswordBody,
  loginBody,
  resetPasswordBody,
  signupBody,
} from './auth.validation.js'

export function authRoutes(auth: AuthService, { cookieSecure }: { cookieSecure: boolean }) {
  const router = Router()
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: cookieSecure, path: '/' }
  const setSession = (res: Response, token: string) => res.cookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_MS })

  router.post('/signup', async (req, res) => {
    const { user, token } = await auth.signUp(signupBody.parse(req.body))
    setSession(res, token).status(201).json({ user })
  })

  router.post('/login', createLoginLimit(), async (req, res) => {
    const { user, token } = await auth.logIn(loginBody.parse(req.body))
    setSession(res, token).json({ user })
  })

  router.post('/logout', async (req, res) => {
    const token = sessionToken(req)
    if (token !== undefined) await auth.logOut(token)
    res.clearCookie(SESSION_COOKIE, cookie).status(204).end()
  })

  router.get('/me', requireUser(auth), (_req, res) => void res.json({ user: currentUser(res) }))

  router.put('/name', requireUser(auth), async (req, res) => {
    await auth.changeName(currentUser(res).id, changeNameBody.parse(req.body).name)
    res.status(204).end()
  })

  router.put('/password', requireUser(auth), createChangePasswordLimit(), async (req, res) => {
    const token = await auth.changePassword(currentUser(res).id, changePasswordBody.parse(req.body))
    setSession(res, token).status(204).end()
  })

  router.post('/forgot-password', createForgotPasswordLimit(), (req, res) => {
    const { email } = forgotPasswordBody.parse(req.body)
    if (!auth.canSendEmail()) throw new UserError(503, 'This site cannot send emails yet, so passwords cannot be reset.')
    // Not awaited: the answer and its timing must not tell whether this email has an account.
    void auth.sendPasswordReset(email).catch(logError)
    res.status(204).end()
  })

  router.post('/reset-password', async (req, res) => {
    const token = await auth.resetPassword(resetPasswordBody.parse(req.body))
    setSession(res, token).status(204).end()
  })

  return router
}
