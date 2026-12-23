import { Router } from 'express'
import { currentUser } from '../auth/auth.middleware.js'
import type { ServersService } from './servers.service.js'
import { positionQuery } from './servers.validation.js'

export function serversRoutes(servers: ServersService) {
  const router = Router()

  router.get('/:id', async (req, res) => {
    const { id, instanceId, name, online, connection: c } = await servers.find(currentUser(res).id, req.params.id)
    const connection = { id: c.id, name: c.name, kind: c.kind }
    res.json({ server: { id, instanceId, name, online, logPath: c.logPath, connection } })
  })

  router.get('/:id/log', async (req, res) => {
    const server = await servers.find(currentUser(res).id, req.params.id)
    const update = await servers.readLog(server, positionQuery.parse(req.query))
    // Log lines can hold private data, so nothing between us and the user may keep a copy.
    res.set('Cache-Control', 'no-store').json(update)
  })

  return router
}
