import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Gateway } from '../../aws/gateway.js'
import type { Database } from '../../database/database.js'
import { awsConnections, servers } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import { LogStreams, type Position } from './log-streams.js'

export type Server = typeof servers.$inferSelect & { connection: typeof awsConnections.$inferSelect }
export type ServersService = ReturnType<typeof createServersService>

/** Servers and their logs. Get a server with `find`, which checks who owns it. */
export function createServersService(db: Database, { aws, demo }: { aws: Gateway; demo: Gateway | null }) {
  const streams = new LogStreams()

  return {
    // Another user's server gives the same 404 as one that doesn't exist.
    async find(userId: string, id: string): Promise<Server> {
      if (z.uuid().safeParse(id).success) {
        const server = await db.query.servers.findFirst({
          where: and(eq(servers.id, id), eq(servers.userId, userId)),
          with: { connection: true },
        })
        if (server) return server
      }
      throw new UserError(404, 'Server not found')
    },

    async readLog({ id, instanceId, connection: c }: Server, position?: Position) {
      const gateway = c.kind === 'demo' ? demo : aws
      if (!gateway) throw new UserError(400, 'Demo mode is off')
      const target = {
        region: c.region,
        roleArn: c.roleArn ?? '',
        externalId: c.externalId,
        instanceId,
        documentName: c.documentName ?? '',
      }
      // The role and document are part of the key: connecting again with a new log path starts a new stream.
      const key = [id, target.roleArn, target.documentName].join('|')
      return streams.poll(key, (cursor) => gateway.readLog(target, cursor), position)
    },
  }
}
