import { Router } from 'express'
import { createOlderLinesLimit, currentUser } from '../auth/auth.middleware.js'
import type { SavedLogsService } from '../saved-logs/saved-logs.service.js'
import { savedLogQuery } from '../saved-logs/saved-logs.validation.js'
import type { ServersService } from './servers.service.js'
import { olderQuery, positionQuery } from './servers.validation.js'

export function serversRoutes(servers: ServersService, savedLogs: SavedLogsService) {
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

  router.use('/:id/log/older', createOlderLinesLimit())
  router.get('/:id/log/older', async (req, res) => {
    const server = await servers.find(currentUser(res).id, req.params.id)
    res.set('Cache-Control', 'no-store').json(await servers.readOlder(server, olderQuery.parse(req.query)))
  })

  router.get('/:id/saved-log', async (req, res) => {
    const server = await servers.find(currentUser(res).id, req.params.id)
    const page = await savedLogs.read(server, savedLogQuery.parse(req.query))
    res.set('Cache-Control', 'no-store').json({ saving: server.connection.saveLogs, ...page })
  })

  router.delete('/:id/saved-log', async (req, res) => {
    await savedLogs.clear(await servers.find(currentUser(res).id, req.params.id))
    res.status(204).end()
  })

  return router
}
