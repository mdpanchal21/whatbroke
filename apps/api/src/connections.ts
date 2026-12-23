import { Router } from 'express'
import type { Pool } from 'pg'
import { z } from 'zod'
import { currentUser } from './auth.js'
import { parseConnectionCode, REGION } from './connection-code.js'
import { UserError } from './errors.js'
import type { FoundServer, Gateway } from './gateway.js'

export type ConnectionOptions = { aws: Gateway; demo: Gateway | null; principalArn: string }

type Row = { id: string; kind: 'aws' | 'demo'; region: string; external_id: string; role_arn: string | null }

const createBody = z.object({
  name: z.string('Enter a name').trim().min(1, 'Enter a name').max(100, 'That name is too long'),
  region: z.string('Choose a region').regex(REGION, 'Choose a valid region'),
})
const codeBody = z.object({ code: z.string('Paste the connection code').max(2000, 'That connection code is too long') })
const LIST = `
  SELECT c.id, c.kind, c.name, c.region, c.status, c.log_path AS "logPath", c.last_checked_at AS "lastCheckedAt",
         c.external_id AS "externalId",
         coalesce(json_agg(json_build_object('id', s.id, 'instanceId', s.instance_id, 'name', s.name,
           'online', s.is_online, 'lastSeenAt', s.last_seen_at) ORDER BY s.name, s.instance_id)
           FILTER (WHERE s.id IS NOT NULL), '[]') AS servers
  FROM aws_connections c LEFT JOIN servers s ON s.connection_id = c.id
  WHERE c.user_id = $1 AND ($2::uuid IS NULL OR c.id = $2)
  GROUP BY c.id ORDER BY c.created_at`

export function connectionsRouter(pool: Pool, options: ConnectionOptions) {
  const router = Router()

  const view = async (userId: string, id: string) => (await pool.query(LIST, [userId, id])).rows[0]

  // Another user's connection gives the same 404 as one that doesn't exist.
  const find = async (userId: string, id: unknown): Promise<Row> => {
    if (z.uuid().safeParse(id).success) {
      const { rows } = await pool.query<Row>('SELECT * FROM aws_connections WHERE id = $1 AND user_id = $2', [id, userId])
      if (rows[0]) return rows[0]
    }
    throw new UserError(404, 'Connection not found')
  }

  /** Saves a successful check: the connection's details and the servers AWS returned. */
  const save = async (
    userId: string,
    id: string,
    servers: FoundServer[],
    details?: { region: string; roleArn: string; documentName: string; logPath: string },
  ) => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (details) {
        await client.query(
          `UPDATE aws_connections SET region = $3, role_arn = $4, document_name = $5, log_path = $6
           WHERE id = $1 AND user_id = $2`,
          [id, userId, details.region, details.roleArn, details.documentName, details.logPath],
        )
      }
      await client.query("UPDATE aws_connections SET status = 'connected', last_checked_at = now() WHERE id = $1 AND user_id = $2", [
        id,
        userId,
      ])
      // Servers that lost the tag, or were deleted, disappear from the list.
      await client.query('DELETE FROM servers WHERE connection_id = $1 AND user_id = $2 AND instance_id <> ALL ($3)', [
        id,
        userId,
        servers.map((s) => s.instanceId),
      ])
      for (const s of servers) {
        await client.query(
          `INSERT INTO servers (user_id, connection_id, instance_id, name, is_online, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (connection_id, instance_id)
           DO UPDATE SET name = excluded.name, is_online = excluded.is_online, last_seen_at = excluded.last_seen_at`,
          [userId, id, s.instanceId, s.name, s.online, s.lastSeenAt],
        )
      }
      await client.query('COMMIT')
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  router.get('/', async (_req, res) => {
    const { rows } = await pool.query(LIST, [currentUser(res).id, null])
    res.json({ connections: rows, demoAvailable: options.demo !== null, principalArn: options.principalArn })
  })

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body)
    const userId = currentUser(res).id
    const { rows } = await pool.query<{ id: string }>(
      'INSERT INTO aws_connections (user_id, name, region) VALUES ($1, $2, $3) RETURNING id',
      [userId, body.name, body.region],
    )
    res.status(201).json({ connection: await view(userId, rows[0]!.id) })
  })

  router.post('/demo', async (_req, res) => {
    if (!options.demo) throw new UserError(404, 'Demo mode is off')
    const userId = currentUser(res).id
    const found = await pool.query<{ id: string }>("SELECT id FROM aws_connections WHERE user_id = $1 AND kind = 'demo'", [userId])
    const id =
      found.rows[0]?.id ??
      (
        await pool.query<{ id: string }>(
          `INSERT INTO aws_connections (user_id, kind, name, region, log_path)
           VALUES ($1, 'demo', 'Demo', 'demo', '/var/log/whatbroke-demo/app.log') RETURNING id`,
          [userId],
        )
      ).rows[0]!.id
    await save(userId, id, await options.demo.listServers({ region: '', roleArn: '', externalId: '' }))
    res.status(201).json({ connection: await view(userId, id) })
  })

  router.get('/:id', async (req, res) => {
    const userId = currentUser(res).id
    const { id } = await find(userId, req.params.id)
    res.json({ connection: await view(userId, id), principalArn: options.principalArn })
  })

  router.post('/:id/connect', async (req, res) => {
    const userId = currentUser(res).id
    const connection = await find(userId, req.params.id)
    if (connection.kind !== 'aws') throw new UserError(400, 'The demo connection does not use a code')
    const details = parseConnectionCode(codeBody.parse(req.body).code)
    // The external ID always comes from our database, never from the user. That stops
    // someone from pasting another customer's role and reading that customer's logs.
    const servers = await options.aws.listServers({ ...details, externalId: connection.external_id })
    await save(userId, connection.id, servers, details)
    res.json({ connection: await view(userId, connection.id) })
  })

  router.post('/:id/refresh', async (req, res) => {
    const userId = currentUser(res).id
    const c = await find(userId, req.params.id)
    const gateway = c.kind === 'demo' ? options.demo : options.aws
    if (!gateway) throw new UserError(400, 'Demo mode is off')
    if (c.kind === 'aws' && !c.role_arn) throw new UserError(400, 'Finish connecting this AWS account first')
    try {
      const target = { region: c.region, roleArn: c.role_arn ?? '', externalId: c.external_id }
      await save(userId, c.id, await gateway.listServers(target))
    } catch (err) {
      await pool.query("UPDATE aws_connections SET status = 'error', last_checked_at = now() WHERE id = $1 AND user_id = $2", [
        c.id,
        userId,
      ])
      throw err
    }
    res.json({ connection: await view(userId, c.id) })
  })

  router.delete('/:id', async (req, res) => {
    const userId = currentUser(res).id
    const { id } = await find(userId, req.params.id)
    await pool.query('DELETE FROM aws_connections WHERE id = $1 AND user_id = $2', [id, userId])
    res.status(204).end()
  })

  return router
}
