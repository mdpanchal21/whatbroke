import { Router } from 'express'
import { currentUser } from '../auth/auth.middleware.js'
import type { ProblemsService } from './problems.service.js'
import { fixedBody, problemsQuery } from './problems.validation.js'

export function problemsRoutes(problems: ProblemsService) {
  const router = Router()

  // Error messages come from the user's log, so nothing between us and the user may keep a copy.
  router.get('/', async (req, res) => {
    const { fixed } = problemsQuery.parse(req.query)
    res.set('Cache-Control', 'no-store').json(await problems.list(currentUser(res).id, fixed))
  })

  router.get('/:id', async (req, res) => {
    const problem = await problems.find(currentUser(res).id, req.params.id)
    res.set('Cache-Control', 'no-store').json({ problem })
  })

  router.put('/:id/fixed', async (req, res) => {
    const { id } = await problems.find(currentUser(res).id, req.params.id)
    await problems.setFixed(currentUser(res).id, id, fixedBody.parse(req.body).fixed)
    res.status(204).end()
  })

  return router
}
