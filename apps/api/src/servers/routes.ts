import { and, eq } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { currentUser } from '../auth/routes.js'
import type { ConnectionOptions } from '../connections/routes.js'
import type { Database } from '../database/database.js'
import { UserError } from '../errors.js'
import { LogStreams } from './log-streams.js'
import { servers } from '../database/schema.js'

const positionQuery = z.object({
  stream: z.uuid('Invalid position').optional(),
  after: z.coerce.number('Invalid position').int('Invalid position').min(0, 'Invalid position').optional(),
})

export function serversRouter(db: Database, options: ConnectionOptions) {
  const router = Router()
  const streams = new LogStreams()

  // Another user's server gives the same 404 as one that doesn't exist.
  const find = async (userId: string, id: string) => {
    if (z.uuid().safeParse(id).success) {
      const server = await db.query.servers.findFirst({
        where: and(eq(servers.id, id), eq(servers.userId, userId)),
        with: { connection: true },
      })
      if (server) return server
    }
    throw new UserError(404, 'Server not found')
  }

  router.get('/:id', async (req, res) => {
    const s = await find(currentUser(res).id, req.params.id)
    res.json({
      server: {
        id: s.id,
        instanceId: s.instanceId,
        name: s.name,
        online: s.online,
        logPath: s.connection.logPath,
        connection: { id: s.connection.id, name: s.connection.name, kind: s.connection.kind },
      },
    })
  })

  router.get('/:id/log', async (req, res) => {
    const s = await find(currentUser(res).id, req.params.id)
    const c = s.connection
    const gateway = c.kind === 'demo' ? options.demo : options.aws
    if (!gateway) throw new UserError(400, 'Demo mode is off')
    const target = {
      region: c.region,
      roleArn: c.roleArn ?? '',
      externalId: c.externalId,
      instanceId: s.instanceId,
      documentName: c.documentName ?? '',
    }
    // The role and document are part of the key: connecting again with a new log path starts a new stream.
    const key = [s.id, target.roleArn, target.documentName].join('|')
    const position = positionQuery.parse(req.query)
    const update = await streams.poll(
      key,
      (cursor) => gateway.readLog(target, cursor),
      position.stream !== undefined && position.after !== undefined
        ? { stream: position.stream, after: position.after }
        : undefined,
    )
    // Log lines can hold private data, so nothing between us and the user may keep a copy.
    res.set('Cache-Control', 'no-store').json(update)
  })

  return router
}
