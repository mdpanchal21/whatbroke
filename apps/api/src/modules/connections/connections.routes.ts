import { Router } from 'express'
import { currentUser } from '../auth/auth.middleware.js'
import type { SavedLogsService } from '../saved-logs/saved-logs.service.js'
import type { ConnectionOptions, ConnectionsService } from './connections.service.js'
import { connectBody, createConnectionBody, renameBody, saveLogsBody } from './connections.validation.js'

export function connectionsRoutes(
  connections: ConnectionsService,
  savedLogs: SavedLogsService,
  { demo, principalArn }: ConnectionOptions,
) {
  const router = Router()

  router.get('/', async (_req, res) => {
    res.json({ connections: await connections.list(currentUser(res).id), demoAvailable: demo !== null, principalArn })
  })

  router.post('/', async (req, res) => {
    const body = createConnectionBody.parse(req.body)
    res.status(201).json({ connection: await connections.create(currentUser(res).id, body) })
  })

  router.post('/demo', async (_req, res) => {
    res.status(201).json({ connection: await connections.openDemo(currentUser(res).id) })
  })

  router.get('/:id', async (req, res) => {
    const { id, userId } = await connections.find(currentUser(res).id, req.params.id)
    res.json({ connection: await connections.view(userId, id), saved: await savedLogs.status(id), principalArn })
  })

  router.get('/:id/setup-guide.pdf', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    const pdf = await connections.setupGuide(connection)
    res.attachment('whatbroke-setup-guide.pdf').send(pdf)
  })

  router.post('/:id/connect', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    const { code, saveLogs } = connectBody.parse(req.body)
    res.json({ connection: await connections.connect(connection, code, saveLogs) })
  })

  router.post('/:id/refresh', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    res.json({ connection: await connections.refresh(connection) })
  })

  router.put('/:id/name', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    await connections.rename(connection, renameBody.parse(req.body).name)
    res.status(204).end()
  })

  router.put('/:id/save-logs', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    await savedLogs.setSaving(connection, saveLogsBody.parse(req.body))
    res.status(204).end()
  })

  router.delete('/:id', async (req, res) => {
    await connections.remove(await connections.find(currentUser(res).id, req.params.id))
    res.status(204).end()
  })

  return router
}
