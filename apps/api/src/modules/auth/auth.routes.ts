import { Router, type CookieOptions, type Response } from 'express'
import {
  createChangePasswordLimit,
  createLoginLimit,
  currentUser,
  requireUser,
  SESSION_COOKIE,
  sessionToken,
} from './auth.middleware.js'
import { SESSION_MS, type AuthService } from './auth.service.js'
import { changeNameBody, changePasswordBody, loginBody, signupBody } from './auth.validation.js'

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

  return router
}
