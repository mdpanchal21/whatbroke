import { and, asc, eq, notInArray, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import type { FoundServer, Gateway } from '../../aws/gateway.js'
import type { Database } from '../../database/database.js'
import { awsConnections, servers } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import { parseConnectionCode, type ConnectionDetails } from './connection-code.js'
import type { NewConnection } from './connections.validation.js'
import { buildSetupGuide } from './setup-guide.js'

export type ConnectionOptions = { aws: Gateway; demo: Gateway | null; principalArn: string }
export type Connection = typeof awsConnections.$inferSelect
export type ConnectionsService = ReturnType<typeof createConnectionsService>

/** AWS connections and the servers found through them. Get a connection with `find`, which checks who owns it. */
export function createConnectionsService(db: Database, { aws, demo, principalArn }: ConnectionOptions) {
  const owned = (userId: string, id: string) => and(eq(awsConnections.id, id), eq(awsConnections.userId, userId))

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
        saveLogs: true,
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

  /**
   * Saves a successful check: the connection's details and the servers AWS returned. All of it, or nothing.
   * With `onlyIf`, an answer that came too late is dropped, because the user connected again in the meantime.
   */
  const save = (
    userId: string,
    id: string,
    found: FoundServer[],
    details?: ConnectionDetails & { saveLogs?: boolean },
    onlyIf?: SQL,
  ) =>
    db.transaction(async (tx) => {
      const updated = await tx
        .update(awsConnections)
        .set({ ...details, status: 'connected', lastCheckedAt: sql`now()` })
        .where(and(owned(userId, id), onlyIf))
      if (updated.rowCount !== 1) return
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

  return {
    list: (userId: string) => list(userId),
    view,

    // Another user's connection gives the same 404 as one that doesn't exist.
    async find(userId: string, id: string): Promise<Connection> {
      if (z.uuid().safeParse(id).success) {
        const [connection] = await db.select().from(awsConnections).where(owned(userId, id))
        if (connection) return connection
      }
      throw new UserError(404, 'Connection not found')
    },

    async create(userId: string, { name, region }: NewConnection) {
      const [created] = await db.insert(awsConnections).values({ userId, name, region }).returning({ id: awsConnections.id })
      return view(userId, created!.id)
    },

    /** Opens the user's demo connection, creating it the first time. */
    async openDemo(userId: string) {
      if (!demo) throw new UserError(404, 'Demo mode is off')
      const [existing] = await db
        .select({ id: awsConnections.id })
        .from(awsConnections)
        .where(and(eq(awsConnections.userId, userId), eq(awsConnections.kind, 'demo')))
      const [connection] = existing
        ? [existing]
        : await db
            .insert(awsConnections)
            .values({ userId, kind: 'demo', name: 'Demo', region: 'demo', logPath: '/var/log/whatbroke-demo/app.log' })
            .returning({ id: awsConnections.id })
      const { id } = connection!
      await save(userId, id, await demo.listServers({ region: '', roleArn: '', externalId: '' }))
      return view(userId, id)
    },

    async setupGuide({ kind, region, externalId }: Connection) {
      if (kind !== 'aws') throw new UserError(400, 'The demo needs no setup')
      if (!principalArn) throw new UserError(409, 'WhatBroke has no AWS identity yet, so there is no setup guide.')
      return buildSetupGuide({ region, externalId, principalArn })
    },

    /** Checks a connection code with AWS, then saves it and the servers it gives access to. */
    async connect({ id, userId, kind, externalId }: Connection, code: string, saveLogs?: boolean) {
      if (kind !== 'aws') throw new UserError(400, 'The demo connection does not use a code')
      const details = parseConnectionCode(code)
      // The external ID always comes from our database, never from the user. That stops
      // someone from pasting another customer's role and reading that customer's logs.
      await save(userId, id, await aws.listServers({ ...details, externalId }), { ...details, saveLogs })
      return view(userId, id)
    },

    /** Asks AWS for the servers again. If that fails, the old list stays and the connection is marked as failed. */
    async refresh({ id, userId, kind, region, roleArn, externalId }: Connection) {
      const gateway = kind === 'demo' ? demo : aws
      if (!gateway) throw new UserError(400, 'Demo mode is off')
      if (kind === 'aws' && !roleArn) throw new UserError(400, 'Finish connecting this AWS account first')
      const sameRole = roleArn ? eq(awsConnections.roleArn, roleArn) : undefined
      try {
        await save(userId, id, await gateway.listServers({ region, roleArn: roleArn ?? '', externalId }), undefined, sameRole)
      } catch (err) {
        await db
          .update(awsConnections)
          .set({ status: 'error', lastCheckedAt: sql`now()` })
          .where(and(owned(userId, id), sameRole))
        throw err
      }
      return view(userId, id)
    },

    async remove({ id, userId }: Connection) {
      await db.delete(awsConnections).where(owned(userId, id))
    },
  }
}
