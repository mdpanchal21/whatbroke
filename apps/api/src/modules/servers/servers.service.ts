import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Gateway } from '../../aws/gateway.js'
import { olderThan, type Before, type Cursor } from '../../aws/log-output.js'
import type { Database } from '../../database/database.js'
import { awsConnections, servers } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import { LogStreams, type Position } from './log-streams.js'

export type Server = typeof servers.$inferSelect & { connection: typeof awsConnections.$inferSelect }
export type ServersService = ReturnType<typeof createServersService>

/** Servers and their logs. Get a server with `find`, which checks who owns it. */
export function createServersService(db: Database, { aws, demo }: { aws: Gateway; demo: Gateway | null }) {
  const streams = new LogStreams()

  /** Reads this server's log directly, from any position. */
  const readerFor = ({ instanceId, connection: c }: Pick<Server, 'instanceId' | 'connection'>) => {
    const gateway = c.kind === 'demo' ? demo : aws
    if (!gateway) throw new UserError(400, 'Demo mode is off')
    const target = {
      region: c.region,
      roleArn: c.roleArn ?? '',
      externalId: c.externalId,
      instanceId,
      documentName: c.documentName ?? '',
    }
    return (from: Cursor | Before) => gateway.readLog(target, from)
  }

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

    async readLog(server: Server, position?: Position) {
      const { roleArn, documentName } = server.connection
      // The role and document are part of the key: connecting again with a new log path starts a new stream.
      return streams.poll([server.id, roleArn, documentName].join('|'), readerFor(server), position)
    },

    /** One page of lines before a position that the browser got from us. Not shared or kept: every tab can go back on its own. */
    async readOlder(server: Server, before: Before) {
      const chunk = await readerFor(server)(before)
      return { lines: chunk.lines, older: olderThan(chunk) }
    },

    readerFor,
  }
}
