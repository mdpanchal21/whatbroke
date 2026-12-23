import { and, asc, eq, notInArray, sql } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { currentUser } from '../auth/routes.js'
import { parseConnectionCode, REGION, type ConnectionDetails } from './connection-code.js'
import type { Database } from '../database/database.js'
import { UserError } from '../errors.js'
import type { FoundServer, Gateway } from '../aws/gateway.js'
import { awsConnections, servers } from '../database/schema.js'
import { buildSetupGuide } from './setup-guide.js'

export type ConnectionOptions = { aws: Gateway; demo: Gateway | null; principalArn: string }

const createBody = z.object({
  name: z.string('Enter a name').trim().min(1, 'Enter a name').max(100, 'That name is too long'),
  region: z.string('Choose a region').regex(REGION, 'Choose a valid region'),
})
const codeBody = z.object({ code: z.string('Paste the connection code').max(2000, 'That connection code is too long') })

export function connectionsRouter(db: Database, options: ConnectionOptions) {
  const router = Router()

  /** What the website may see: every connection of this user, or only the one with `id`. */
  const list = (userId: string, id?: string) =>
    db.query.awsConnections.findMany({
      columns: {
        id: true,
        kind: true,
        name: true,
        region: true,
        status: true,
        logPath: true,
        lastCheckedAt: true,
        externalId: true,
      },
      with: {
        servers: {
          columns: { id: true, instanceId: true, name: true, online: true, lastSeenAt: true },
          orderBy: [asc(servers.name), asc(servers.instanceId)],
        },
      },
      where: and(eq(awsConnections.userId, userId), id ? eq(awsConnections.id, id) : undefined),
      orderBy: asc(awsConnections.createdAt),
    })
  const view = async (userId: string, id: string) => (await list(userId, id))[0]
  const owned = (userId: string, id: string) => and(eq(awsConnections.id, id), eq(awsConnections.userId, userId))

  // Another user's connection gives the same 404 as one that doesn't exist.
  const find = async (userId: string, id: string) => {
    if (z.uuid().safeParse(id).success) {
      const [connection] = await db.select().from(awsConnections).where(owned(userId, id))
      if (connection) return connection
    }
    throw new UserError(404, 'Connection not found')
  }

  /** Saves a successful check: the connection's details and the servers AWS returned. All of it, or nothing. */
  const save = (userId: string, id: string, found: FoundServer[], details?: ConnectionDetails) =>
    db.transaction(async (tx) => {
      await tx
        .update(awsConnections)
        .set({ ...details, status: 'connected', lastCheckedAt: sql`now()` })
        .where(owned(userId, id))
      // Servers that lost the tag, or were deleted, disappear from the list.
      await tx.delete(servers).where(
        and(
          eq(servers.connectionId, id),
          eq(servers.userId, userId),
          notInArray(
            servers.instanceId,
            found.map((s) => s.instanceId),
          ),
        ),
      )
      for (const { instanceId, ...changes } of found) {
        await tx
          .insert(servers)
          .values({ userId, connectionId: id, instanceId, ...changes })
          .onConflictDoUpdate({ target: [servers.connectionId, servers.instanceId], set: changes })
      }
    })

  router.get('/', async (_req, res) => {
    res.json({
      connections: await list(currentUser(res).id),
      demoAvailable: options.demo !== null,
      principalArn: options.principalArn,
    })
  })

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body)
    const userId = currentUser(res).id
    const [created] = await db
      .insert(awsConnections)
      .values({ userId, ...body })
      .returning({ id: awsConnections.id })
    res.status(201).json({ connection: await view(userId, created!.id) })
  })

  router.post('/demo', async (_req, res) => {
    if (!options.demo) throw new UserError(404, 'Demo mode is off')
    const userId = currentUser(res).id
    const [existing] = await db
      .select({ id: awsConnections.id })
      .from(awsConnections)
      .where(and(eq(awsConnections.userId, userId), eq(awsConnections.kind, 'demo')))
    const [demo] = existing
      ? [existing]
      : await db
          .insert(awsConnections)
          .values({ userId, kind: 'demo', name: 'Demo', region: 'demo', logPath: '/var/log/whatbroke-demo/app.log' })
          .returning({ id: awsConnections.id })
    const { id } = demo!
    await save(userId, id, await options.demo.listServers({ region: '', roleArn: '', externalId: '' }))
    res.status(201).json({ connection: await view(userId, id) })
  })

  router.get('/:id', async (req, res) => {
    const userId = currentUser(res).id
    const { id } = await find(userId, req.params.id)
    res.json({ connection: await view(userId, id), principalArn: options.principalArn })
  })

  router.get('/:id/setup-guide.pdf', async (req, res) => {
    const c = await find(currentUser(res).id, req.params.id)
    if (c.kind !== 'aws') throw new UserError(400, 'The demo needs no setup')
    if (!options.principalArn) throw new UserError(409, 'WhatBroke has no AWS identity yet, so there is no setup guide.')
    const pdf = await buildSetupGuide({ region: c.region, externalId: c.externalId, principalArn: options.principalArn })
    res.attachment('whatbroke-setup-guide.pdf').send(pdf)
  })

  router.post('/:id/connect', async (req, res) => {
    const userId = currentUser(res).id
    const connection = await find(userId, req.params.id)
    if (connection.kind !== 'aws') throw new UserError(400, 'The demo connection does not use a code')
    const details = parseConnectionCode(codeBody.parse(req.body).code)
    // The external ID always comes from our database, never from the user. That stops
    // someone from pasting another customer's role and reading that customer's logs.
    const found = await options.aws.listServers({ ...details, externalId: connection.externalId })
    await save(userId, connection.id, found, details)
    res.json({ connection: await view(userId, connection.id) })
  })

  router.post('/:id/refresh', async (req, res) => {
    const userId = currentUser(res).id
    const c = await find(userId, req.params.id)
    const gateway = c.kind === 'demo' ? options.demo : options.aws
    if (!gateway) throw new UserError(400, 'Demo mode is off')
    if (c.kind === 'aws' && !c.roleArn) throw new UserError(400, 'Finish connecting this AWS account first')
    try {
      const target = { region: c.region, roleArn: c.roleArn ?? '', externalId: c.externalId }
      await save(userId, c.id, await gateway.listServers(target))
    } catch (err) {
      await db
        .update(awsConnections)
        .set({ status: 'error', lastCheckedAt: sql`now()` })
        .where(owned(userId, c.id))
      throw err
    }
    res.json({ connection: await view(userId, c.id) })
  })

  router.delete('/:id', async (req, res) => {
    const userId = currentUser(res).id
    const { id } = await find(userId, req.params.id)
    await db.delete(awsConnections).where(owned(userId, id))
    res.status(204).end()
  })

  return router
}
