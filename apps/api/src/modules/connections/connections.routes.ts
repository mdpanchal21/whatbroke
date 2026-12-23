import { Router } from 'express'
import { currentUser } from '../auth/auth.middleware.js'
import type { ConnectionOptions, ConnectionsService } from './connections.service.js'
import { connectBody, createConnectionBody } from './connections.validation.js'

export function connectionsRoutes(connections: ConnectionsService, { demo, principalArn }: ConnectionOptions) {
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
    res.json({ connection: await connections.view(userId, id), principalArn })
  })

  router.get('/:id/setup-guide.pdf', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    const pdf = await connections.setupGuide(connection)
    res.attachment('whatbroke-setup-guide.pdf').send(pdf)
  })

  router.post('/:id/connect', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    const { code } = connectBody.parse(req.body)
    res.json({ connection: await connections.connect(connection, code) })
  })

  router.post('/:id/refresh', async (req, res) => {
    const connection = await connections.find(currentUser(res).id, req.params.id)
    res.json({ connection: await connections.refresh(connection) })
  })

  router.delete('/:id', async (req, res) => {
    await connections.remove(await connections.find(currentUser(res).id, req.params.id))
    res.status(204).end()
  })

  return router
}
