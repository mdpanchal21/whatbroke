import { Router } from 'express'
import type { Pool } from 'pg'
import { z } from 'zod'
import { currentUser } from './auth.js'
import type { ConnectionOptions } from './connections.js'
import { UserError } from './errors.js'
import { LogStreams } from './log-streams.js'

const positionQuery = z.object({
  stream: z.uuid('Invalid position').optional(),
  after: z.coerce.number('Invalid position').int('Invalid position').min(0, 'Invalid position').optional(),
})

type Row = {
  id: string
  instance_id: string
  name: string
  is_online: boolean
  connection_id: string
  connection_name: string
  kind: 'aws' | 'demo'
  region: string
  role_arn: string | null
  external_id: string
  document_name: string | null
  log_path: string | null
}

export function serversRouter(pool: Pool, options: ConnectionOptions) {
  const router = Router()
  const streams = new LogStreams()

  // Another user's server gives the same 404 as one that doesn't exist.
  const find = async (userId: string, id: unknown): Promise<Row> => {
    if (z.uuid().safeParse(id).success) {
      const { rows } = await pool.query<Row>(
        `SELECT s.id, s.instance_id, s.name, s.is_online, c.id AS connection_id, c.name AS connection_name,
                c.kind, c.region, c.role_arn, c.external_id, c.document_name, c.log_path
         FROM servers s JOIN aws_connections c ON c.id = s.connection_id
         WHERE s.id = $1 AND s.user_id = $2`,
        [id, userId],
      )
      if (rows[0]) return rows[0]
    }
    throw new UserError(404, 'Server not found')
  }

  router.get('/:id', async (req, res) => {
    const s = await find(currentUser(res).id, req.params.id)
    res.json({
      server: {
        id: s.id,
        instanceId: s.instance_id,
        name: s.name,
        online: s.is_online,
        logPath: s.log_path,
        connection: { id: s.connection_id, name: s.connection_name, kind: s.kind },
      },
    })
  })

  router.get('/:id/log', async (req, res) => {
    const s = await find(currentUser(res).id, req.params.id)
    const gateway = s.kind === 'demo' ? options.demo : options.aws
    if (!gateway) throw new UserError(400, 'Demo mode is off')
    const target = {
      region: s.region,
      roleArn: s.role_arn ?? '',
      externalId: s.external_id,
      instanceId: s.instance_id,
      documentName: s.document_name ?? '',
    }
    // The role and document are part of the key: connecting again with a new log path starts a new stream.
    const key = [s.id, target.roleArn, target.documentName].join('|')
    const position = positionQuery.parse(req.query)
    const update = await streams.poll(
      key,
      (cursor) => gateway.readLog(target, cursor),
      position.stream !== undefined && position.after !== undefined ? { stream: position.stream, after: position.after } : undefined,
    )
    // Log lines can hold private data, so nothing between us and the user may keep a copy.
    res.set('Cache-Control', 'no-store').json(update)
  })

  return router
}
